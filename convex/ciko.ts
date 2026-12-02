/// <reference types="node" />
import { v } from 'convex/values';
import { action, internalQuery } from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { materialType } from './schema';
import { resolveAuth } from './lib/guards';
import {
  isPublicDiscoveryItem,
  sortByDistanceThenUrgency,
} from '../src/lib/discovery';
import { calculateHaversineDistanceMeters } from '../src/lib/geo';
import {
  buildCikoSystemInstruction,
  buildExploreParamsFromPreferences,
  buildPlaceholderReply,
  CIKO_MAX_HISTORY_TURNS,
  CIKO_MAX_MESSAGE_LENGTH,
  CIKO_REFUSAL_JAILBREAK,
  evaluateCikoInput,
  extractFoodPreferences,
  matchCatalogItems,
  sanitizeCikoReply,
  sanitizeUntrustedText,
  shouldRecommendItems,
  type CikoCatalogItem,
  type CikoExploreParams,
  type CikoHistoryEntry,
} from '../src/lib/ciko-guardrails';

/**
 * Placeholder Gemini AI Studio API key.
 * Set `GEMINI_API_KEY` in Convex Dashboard -> Settings -> Environment Variables
 * to switch Ciko from placeholder mode to live Gemini AI Studio responses.
 */
export const GEMINI_API_KEY_PLACEHOLDER = 'YOUR_GEMINI_AI_STUDIO_API_KEY';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

const DEFAULT_FALLBACK_LAT = -7.2823;
const DEFAULT_FALLBACK_LNG = 112.7949;
const MAX_CATALOG_RADIUS_METERS = 30_000;
const GEMINI_TIMEOUT_MS = 15_000;
const SAFE_MODEL_NAME_PATTERN = /^[a-zA-Z0-9._-]{3,64}$/;

const catalogItemValidator = v.object({
  id: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  merchantName: v.string(),
  materialType,
  dietaryTags: v.array(v.string()),
  originalPrice: v.number(),
  currentPrice: v.number(),
  remainingQuantity: v.number(),
  pickupStartAt: v.number(),
  pickupEndAt: v.number(),
  distanceMeters: v.number(),
});

const exploreParamsValidator = v.object({
  q: v.optional(v.string()),
  category: v.optional(v.union(materialType, v.literal('all'))),
  distance: v.optional(
    v.union(
      v.literal('30000'),
      v.literal('2000'),
      v.literal('3000'),
      v.literal('5000'),
    ),
  ),
  price: v.optional(
    v.union(
      v.literal('all'),
      v.literal('15000'),
      v.literal('20000'),
      v.literal('30000'),
    ),
  ),
  pickup: v.optional(
    v.union(v.literal('all'), v.literal('before_18'), v.literal('after_18')),
  ),
  dietary: v.optional(
    v.union(
      v.literal('all'),
      v.literal('halal'),
      v.literal('vegetarian'),
      v.literal('vegan'),
      v.literal('dairy-free'),
      v.literal('nut-free'),
    ),
  ),
});

type CatalogSnapshot = {
  items: CikoCatalogItem[];
  userRole?: string;
};

export type CikoChatResult = {
  reply: string;
  mode: 'gemini' | 'placeholder' | 'guardrail' | 'fallback';
  blocked: boolean;
  recommendedItems: CikoCatalogItem[];
  exploreParams?: CikoExploreParams;
};

function sanitizeCoordinates(
  latitude: number | undefined,
  longitude: number | undefined,
): { latitude: number; longitude: number } {
  const validLat =
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90;
  const validLng =
    typeof longitude === 'number' &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180;

  return {
    latitude: validLat ? latitude : DEFAULT_FALLBACK_LAT,
    longitude: validLng ? longitude : DEFAULT_FALLBACK_LNG,
  };
}

function buildGeminiContents(
  history: readonly CikoHistoryEntry[],
  currentUserMessage: string,
): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  for (const turn of history) {
    const cleanText = sanitizeUntrustedText(turn.text, CIKO_MAX_MESSAGE_LENGTH);
    if (!cleanText) continue;

    // Gemini requires multi-turn history to start with a user message and strictly alternate roles.
    if (contents.length === 0 && turn.role !== 'user') continue;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === turn.role) continue;

    contents.push({
      role: turn.role,
      parts: [
        {
          text:
            turn.role === 'user'
              ? `<user_message>${cleanText}</user_message>`
              : cleanText,
        },
      ],
    });
  }

  // Ensure the turn immediately preceding the new user message is a model turn (or empty).
  if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
    contents.pop();
  }

  const sanitizedCurrent = sanitizeUntrustedText(
    currentUserMessage,
    CIKO_MAX_MESSAGE_LENGTH,
  );
  contents.push({
    role: 'user',
    parts: [{ text: `<user_message>${sanitizedCurrent}</user_message>` }],
  });

  return contents;
}

export const getCatalogSnapshot = internalQuery({
  args: {
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({
    items: v.array(catalogItemValidator),
    userRole: v.optional(v.string()),
  }),
  handler: async (ctx, args): Promise<CatalogSnapshot> => {
    const coords = sanitizeCoordinates(args.latitude, args.longitude);
    const [user, activeItems] = await Promise.all([
      resolveAuth(ctx, args.sessionToken),
      ctx.db
        .query('surplusItems')
        .withIndex('by_status', (q) => q.eq('status', 'active'))
        .take(120),
    ]);

    const uniqueMerchantIds = [
      ...new Set(activeItems.map((item) => item.merchantId)),
    ];
    const merchantDocs = await Promise.all(
      uniqueMerchantIds.map((merchantId) => ctx.db.get(merchantId)),
    );
    const merchantMap = new Map<Id<'merchants'>, Doc<'merchants'>>();
    for (const merchant of merchantDocs) {
      if (merchant) merchantMap.set(merchant._id, merchant);
    }

    const now = Date.now();
    const candidates: CikoCatalogItem[] = [];

    for (const item of activeItems) {
      const merchant = merchantMap.get(item.merchantId);
      if (!isPublicDiscoveryItem(item, merchant, now)) continue;

      const distanceMeters = calculateHaversineDistanceMeters(
        coords.latitude,
        coords.longitude,
        merchant.latitude,
        merchant.longitude,
      );
      if (distanceMeters > MAX_CATALOG_RADIUS_METERS) continue;

      candidates.push({
        id: item._id,
        name: item.name,
        description: item.description,
        merchantName: merchant.name,
        materialType: item.materialType,
        dietaryTags: item.dietaryTags,
        originalPrice: item.originalPrice,
        currentPrice: item.currentPrice,
        remainingQuantity: item.remainingQuantity,
        pickupStartAt: item.pickupStartAt,
        pickupEndAt: item.pickupEndAt,
        distanceMeters: Math.round(distanceMeters),
      });
    }

    const ranked = sortByDistanceThenUrgency(candidates).slice(0, 40);
    return {
      items: ranked,
      userRole: user?.role,
    };
  },
});

export const chat = action({
  args: {
    message: v.string(),
    history: v.optional(
      v.array(
        v.object({
          role: v.union(v.literal('user'), v.literal('model')),
          text: v.string(),
        }),
      ),
    ),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    sessionToken: v.optional(v.string()),
  },
  returns: v.object({
    reply: v.string(),
    mode: v.union(
      v.literal('gemini'),
      v.literal('placeholder'),
      v.literal('guardrail'),
      v.literal('fallback'),
    ),
    blocked: v.boolean(),
    recommendedItems: v.array(catalogItemValidator),
    exploreParams: v.optional(exploreParamsValidator),
  }),
  handler: async (ctx, args): Promise<CikoChatResult> => {
    const boundedHistory: CikoHistoryEntry[] = (args.history ?? [])
      .slice(-CIKO_MAX_HISTORY_TURNS)
      .map((entry) => ({
        role: entry.role,
        text: entry.text.slice(0, CIKO_MAX_MESSAGE_LENGTH),
      }));

    // Layer 1 & 2: Server-side anti-jailbreak + strict topic allowlist before any DB or LLM call.
    const guardrail = evaluateCikoInput(args.message, boundedHistory);
    if (!guardrail.allowed) {
      return {
        reply: guardrail.refusal,
        mode: 'guardrail',
        blocked: true,
        recommendedItems: [],
      };
    }

    const snapshot: CatalogSnapshot = await ctx.runQuery(
      internal.ciko.getCatalogSnapshot,
      {
        latitude: args.latitude,
        longitude: args.longitude,
        sessionToken: args.sessionToken,
      },
    );

    const prefs = extractFoodPreferences(args.message);
    const wantsFood = shouldRecommendItems(guardrail.intent);
    const recommendedItems = wantsFood
      ? matchCatalogItems(snapshot.items, prefs, 3)
      : [];
    const exploreParams = wantsFood
      ? buildExploreParamsFromPreferences(prefs)
      : undefined;

    const apiKey = (
      process.env.GEMINI_API_KEY ?? GEMINI_API_KEY_PLACEHOLDER
    ).trim();
    if (!apiKey || apiKey === GEMINI_API_KEY_PLACEHOLDER) {
      return {
        reply: buildPlaceholderReply(
          guardrail.intent,
          guardrail.normalized,
          prefs,
          recommendedItems,
        ),
        mode: 'placeholder',
        blocked: false,
        recommendedItems,
        ...(exploreParams ? { exploreParams } : {}),
      };
    }

    const configuredModel = (
      process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL
    ).trim();
    const model = SAFE_MODEL_NAME_PATTERN.test(configuredModel)
      ? configuredModel
      : DEFAULT_GEMINI_MODEL;

    const generationConfig: Record<string, unknown> = {
      temperature: 0.25,
      maxOutputTokens: 600,
    };
    if (model.startsWith('gemini-2.5-')) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const recommendedIds = new Set(recommendedItems.map((item) => item.id));
    const prioritizedCatalog = [
      ...recommendedItems,
      ...snapshot.items.filter((item) => !recommendedIds.has(item.id)),
    ];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

    try {
      const response: Response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            system_instruction: {
              parts: [
                {
                  text: buildCikoSystemInstruction(
                    prioritizedCatalog,
                    snapshot.userRole,
                  ),
                },
              ],
            },
            contents: buildGeminiContents(boundedHistory, args.message),
            generationConfig,
          }),
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        console.warn(`Ciko Gemini API non-OK response: HTTP ${response.status}`);
        return {
          reply: buildPlaceholderReply(
            guardrail.intent,
            guardrail.normalized,
            prefs,
            recommendedItems,
          ),
          mode: 'fallback',
          blocked: false,
          recommendedItems,
          ...(exploreParams ? { exploreParams } : {}),
        };
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: unknown }> };
        }>;
      };
      const parts = data.candidates?.[0]?.content?.parts ?? [];
      const rawText = parts
        .map((part) => (typeof part.text === 'string' ? part.text : ''))
        .join('')
        .trim();

      if (!rawText) {
        return {
          reply: buildPlaceholderReply(
            guardrail.intent,
            guardrail.normalized,
            prefs,
            recommendedItems,
          ),
          mode: 'fallback',
          blocked: false,
          recommendedItems,
          ...(exploreParams ? { exploreParams } : {}),
        };
      }

      // Layer 4: Post-LLM output guardrail (leak, delimiter, and code-block filter).
      const safeReply = sanitizeCikoReply(rawText);
      if (safeReply === CIKO_REFUSAL_JAILBREAK) {
        return {
          reply: safeReply,
          mode: 'guardrail',
          blocked: true,
          recommendedItems: [],
        };
      }

      return {
        reply: safeReply,
        mode: 'gemini',
        blocked: false,
        recommendedItems,
        ...(exploreParams ? { exploreParams } : {}),
      };
    } catch {
      console.warn('Ciko Gemini API request failed or timed out; using fallback');
      return {
        reply: buildPlaceholderReply(
          guardrail.intent,
          guardrail.normalized,
          prefs,
          recommendedItems,
        ),
        mode: 'fallback',
        blocked: false,
        recommendedItems,
        ...(exploreParams ? { exploreParams } : {}),
      };
    } finally {
      clearTimeout(timeoutId);
    }
  },
});
