import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { MAPBOX_ACCESS_TOKEN } from '@env';
import {
  AlertCircle,
  Crosshair,
  Maximize2,
  Minimize2,
  Navigation,
} from 'lucide-react-native';
import { formatDistance } from '@/lib/format';
import { colors, radius } from '@/theme/tokens';

export type DeliveryMapStop = {
  id: string;
  kind: 'pickup' | 'dropoff';
  label: string;
  latitude: number;
  longitude: number;
  completed?: boolean;
};

type DeliveryMapPayload = {
  driver: { latitude: number; longitude: number; heading?: number } | null;
  stops: readonly DeliveryMapStop[];
};

type RouteSummary = {
  distanceMeters: number;
  durationMinutes: number;
  nextInstruction?: string;
};

function buildLeafletHtml(mapboxToken: string, initialPayload: DeliveryMapPayload) {
  const tileUrl = mapboxToken
    ? `https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/256/{z}/{x}/{y}?access_token=${encodeURIComponent(mapboxToken)}`
    : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

  const initialJson = JSON.stringify(initialPayload);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  html,body,#map{margin:0;padding:0;width:100%;height:100%;overflow:hidden;font-family:system-ui,-apple-system,sans-serif;}
  .cirquo-pin{box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;color:#fff;font-size:11px;font-weight:800;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.28);}
  .pin-pickup{background:#1BAC4B;}
  .pin-dropoff{background:#D97706;}
  .pin-done{background:#94A3B8;opacity:.75;}
  .pin-driver-arrow{width:26px;height:26px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35));}
  .pin-driver-arrow svg{transition:transform .25s ease;}
</style>
</head>
<body>
<div id="map"></div>
<script>
(function(){
  try {
    var MAPBOX_TOKEN = ${JSON.stringify(mapboxToken)};
    var map = L.map('map', { zoomControl: true, attributionControl: false });
    L.tileLayer(${JSON.stringify(tileUrl)}, { maxZoom: 19 }).addTo(map);

    var markerLayer = L.layerGroup().addTo(map);
    var routeLayer = L.layerGroup().addTo(map);
    var hasFitted = false;
    var lastBounds = [];
    var lastRouteKey = '';
    var lastRouteDriver = null;
    var lastRouteAt = 0;
    var routeReqSeq = 0;
    var driverMarker = null;
    var lastDriverHeading = 0;
    var driverHasExplicitHeading = false;

    function bearingDeg(from, to) {
      var toRad = Math.PI / 180;
      var lat1 = from[0] * toRad, lat2 = to[0] * toRad;
      var dLng = (to[1] - from[1]) * toRad;
      var y = Math.sin(dLng) * Math.cos(lat2);
      var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
      return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    }

    function buildDriverArrowIcon(deg) {
      var angle = Math.round(deg || 0);
      var svg = '<svg width="24" height="24" viewBox="0 0 24 24" style="transform:rotate(' + angle + 'deg)">' +
        '<path d="M12 2.5L20 20.5L12 16.5L4 20.5Z" fill="#14532D" stroke="#FFFFFF" stroke-width="2.2" stroke-linejoin="round"/>' +
        '<path d="M12 5.2L17.4 17.5L12 14.8Z" fill="#1BAC4B"/>' +
        '</svg>';
      return L.divIcon({
        className: '',
        html: '<div class="pin-driver-arrow">' + svg + '</div>',
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });
    }

    function escapeHtml(str) {
      return String(str || '').replace(/[&<>"']/g, function(ch) {
        return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch];
      });
    }

    function haversineMeters(a, b) {
      var R = 6371000;
      var toRad = Math.PI / 180;
      var dLat = (b[0] - a[0]) * toRad;
      var dLng = (b[1] - a[1]) * toRad;
      var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
      return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
    }

    function drawFallbackLine(coords) {
      routeLayer.clearLayers();
      if (coords.length >= 2) {
        L.polyline(coords, { color: '#1BAC4B', weight: 4, opacity: 0.78, dashArray: '8 6' }).addTo(routeLayer);
      }
    }

    function drawRoadGeometry(geoCoords) {
      routeLayer.clearLayers();
      var latLngs = geoCoords.map(function(pt) { return [pt[1], pt[0]]; });
      if (latLngs.length >= 2) {
        L.polyline(latLngs, { color: '#0F6E30', weight: 7, opacity: 0.45 }).addTo(routeLayer);
        L.polyline(latLngs, { color: '#1BAC4B', weight: 4.5, opacity: 0.95 }).addTo(routeLayer);
      }
    }

    function fetchRoadRoute(waypoints) {
      if (waypoints.length < 2) {
        routeLayer.clearLayers();
        return;
      }
      var seq = ++routeReqSeq;
      var coordPath = waypoints.map(function(p) { return p[1].toFixed(6) + ',' + p[0].toFixed(6); }).join(';');

      function applyRoute(route) {
        if (seq !== routeReqSeq) return;
        if (!route || !route.geometry || !route.geometry.coordinates) {
          drawFallbackLine(waypoints);
          return;
        }
        drawRoadGeometry(route.geometry.coordinates);
        if (driverMarker && !driverHasExplicitHeading && route.geometry.coordinates.length >= 2) {
          var c0 = route.geometry.coordinates[0];
          var c1 = route.geometry.coordinates[1];
          lastDriverHeading = bearingDeg([c0[1], c0[0]], [c1[1], c1[0]]);
          driverMarker.setIcon(buildDriverArrowIcon(lastDriverHeading));
        }
        var nextStep = null;
        if (route.legs && route.legs[0] && route.legs[0].steps && route.legs[0].steps.length > 0) {
          var steps = route.legs[0].steps;
          var chosen = steps.length > 1 && steps[0].distance < 25 ? steps[1] : steps[0];
          if (chosen && chosen.maneuver && chosen.maneuver.instruction) {
            nextStep = chosen.maneuver.instruction;
          } else if (chosen && chosen.name) {
            nextStep = 'Ikuti ' + chosen.name;
          }
        }
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'route',
            distanceMeters: Math.round(route.distance || 0),
            durationSeconds: Math.round(route.duration || 0),
            nextInstruction: nextStep || ''
          }));
        }
      }

      function tryOsrm() {
        var osrmUrl = 'https://router.project-osrm.org/route/v1/driving/' + coordPath + '?overview=full&geometries=geojson&steps=true';
        fetch(osrmUrl)
          .then(function(r) { return r.ok ? r.json() : Promise.reject(new Error('osrm')); })
          .then(function(json) {
            if (json && json.routes && json.routes[0]) applyRoute(json.routes[0]);
            else drawFallbackLine(waypoints);
          })
          .catch(function() { drawFallbackLine(waypoints); });
      }

      if (MAPBOX_TOKEN) {
        var mbUrl = 'https://api.mapbox.com/directions/v5/mapbox/driving/' + coordPath +
          '?geometries=geojson&overview=full&steps=true&language=id&access_token=' + encodeURIComponent(MAPBOX_TOKEN);
        fetch(mbUrl)
          .then(function(r) { return r.ok ? r.json() : Promise.reject(new Error('mapbox')); })
          .then(function(json) {
            if (json && json.routes && json.routes[0]) applyRoute(json.routes[0]);
            else tryOsrm();
          })
          .catch(tryOsrm);
      } else {
        tryOsrm();
      }
    }

    window.recenterDeliveryMap = function() {
      if (lastBounds.length === 1) {
        map.setView(lastBounds[0], 15);
      } else if (lastBounds.length > 1) {
        map.fitBounds(lastBounds, { padding: [36, 36], maxZoom: 16 });
      }
    };

    window.updateDeliveryMap = function(data) {
      markerLayer.clearLayers();
      var bounds = [];
      var waypoints = [];
      var pendingStopKey = [];

      driverMarker = null;
      if (data.driver) {
        var dPos = [data.driver.latitude, data.driver.longitude];
        bounds.push(dPos);
        waypoints.push(dPos);
        var nextPending = (data.stops || []).find(function(s) { return !s.completed; });
        if (typeof data.driver.heading === 'number' && data.driver.heading >= 0) {
          lastDriverHeading = data.driver.heading;
          driverHasExplicitHeading = true;
        } else {
          driverHasExplicitHeading = false;
          if (nextPending) {
            lastDriverHeading = bearingDeg(dPos, [nextPending.latitude, nextPending.longitude]);
          }
        }
        driverMarker = L.marker(dPos, {
          icon: buildDriverArrowIcon(lastDriverHeading),
          zIndexOffset: 1000
        }).bindPopup('<strong>Posisi Driver (GPS Live)</strong>').addTo(markerLayer);
      }

      var pickupNum = 0;
      var dropoffNum = 0;
      (data.stops || []).forEach(function(stop) {
        var pos = [stop.latitude, stop.longitude];
        bounds.push(pos);
        if (!stop.completed) {
          waypoints.push(pos);
          pendingStopKey.push(stop.id);
        }
        var code = stop.kind === 'pickup' ? ('P' + (++pickupNum)) : ('A' + (++dropoffNum));
        var cls = stop.completed ? 'cirquo-pin pin-done' : (stop.kind === 'pickup' ? 'cirquo-pin pin-pickup' : 'cirquo-pin pin-dropoff');
        var roleText = stop.kind === 'pickup' ? 'Ambil di Merchant' : 'Tujuan Antar';
        L.marker(pos, {
          icon: L.divIcon({ className: '', html: '<div class="' + cls + '">' + code + '</div>', iconSize: [28, 28], iconAnchor: [14, 14] })
        }).bindPopup('<strong>' + escapeHtml(roleText) + '</strong><br/>' + escapeHtml(stop.label)).addTo(markerLayer);
      });

      lastBounds = bounds;

      if (!hasFitted && bounds.length > 0) {
        hasFitted = true;
        window.recenterDeliveryMap();
      } else if (bounds.length === 0) {
        map.setView([-7.2823, 112.7949], 14);
      }

      var routeKey = pendingStopKey.join('|');
      var now = Date.now();
      var movedEnough = !lastRouteDriver || !data.driver ||
        haversineMeters(lastRouteDriver, [data.driver.latitude, data.driver.longitude]) >= 35;
      var shouldRefreshRoute = routeKey !== lastRouteKey || (movedEnough && now - lastRouteAt > 10000);

      if (waypoints.length < 2) {
        routeLayer.clearLayers();
        lastRouteKey = '';
      } else if (shouldRefreshRoute) {
        lastRouteKey = routeKey;
        lastRouteDriver = data.driver ? [data.driver.latitude, data.driver.longitude] : null;
        lastRouteAt = now;
        drawFallbackLine(waypoints);
        fetchRoadRoute(waypoints);
      }
    };

    window.updateDeliveryMap(${initialJson});
  } catch (err) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error' }));
    }
  }
})();
</script>
</body>
</html>`;
}

function DeliveryMapCanvas({
  driverLocation,
  stops,
  showNavigationBanner,
  isFullscreen,
  onToggleFullscreen,
  topOffset = 8,
  bottomOffset = 8,
}: {
  driverLocation: { latitude: number; longitude: number; heading?: number } | null;
  stops: readonly DeliveryMapStop[];
  showNavigationBanner: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  topOffset?: number;
  bottomOffset?: number;
}) {
  const webViewRef = useRef<WebView<object>>(null);
  const [hasError, setHasError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const mapboxToken = MAPBOX_ACCESS_TOKEN?.trim() ?? '';

  const initialPayloadRef = useRef<DeliveryMapPayload>({
    driver: driverLocation,
    stops,
  });

  const html = useMemo(
    () => buildLeafletHtml(mapboxToken, initialPayloadRef.current),
    [mapboxToken],
  );

  useEffect(() => {
    if (!loaded || hasError) return;
    const payload = JSON.stringify({ driver: driverLocation, stops });
    webViewRef.current?.injectJavaScript(
      `window.updateDeliveryMap && window.updateDeliveryMap(${payload}); true;`,
    );
  }, [driverLocation, stops, loaded, hasError]);

  if (hasError) {
    return (
      <View style={styles.fallback}>
        <AlertCircle size={24} color={colors.mutedForeground} />
        <Text style={styles.fallbackTitle}>Peta GPS tidak dapat dimuat</Text>
        <Text style={styles.fallbackBody}>
          Status dan jarak pengantaran tetap diperbarui secara langsung di bawah.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.canvas}>
      <WebView<object>
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://cirquo.local' }}
        javaScriptEnabled
        domStorageEnabled
        nestedScrollEnabled
        onLoadEnd={() => setLoaded(true)}
        onError={() => setHasError(true)}
        onMessage={(event: WebViewMessageEvent) => {
          try {
            const msg = JSON.parse(event.nativeEvent.data) as {
              type?: string;
              distanceMeters?: number;
              durationSeconds?: number;
              nextInstruction?: string;
            };
            if (msg.type === 'error') {
              setHasError(true);
            } else if (
              msg.type === 'route' &&
              typeof msg.distanceMeters === 'number' &&
              typeof msg.durationSeconds === 'number'
            ) {
              setRouteSummary({
                distanceMeters: msg.distanceMeters,
                durationMinutes: Math.max(1, Math.ceil(msg.durationSeconds / 60)),
                nextInstruction: msg.nextInstruction || undefined,
              });
            }
          } catch {
            // Ignore malformed WebView bridge messages
          }
        }}
        style={styles.webview}
      />

      {showNavigationBanner && routeSummary ? (
        <View style={[styles.navBanner, { top: topOffset }]}>
          <Navigation size={15} color={colors.white} style={{ marginTop: 1 }} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={2} style={styles.navBannerText}>
              {routeSummary.nextInstruction ?? 'Rute jalan aktif'}
            </Text>
            <Text style={styles.navBannerMeta}>
              {formatDistance(routeSummary.distanceMeters)} · estimasi ~
              {routeSummary.durationMinutes} mnt
            </Text>
          </View>
        </View>
      ) : null}

      <View style={[styles.mapControls, { bottom: bottomOffset }]}>
        <Pressable
          onPress={onToggleFullscreen}
          hitSlop={6}
          accessibilityLabel={isFullscreen ? 'Perkecil peta' : 'Perbesar peta'}
          style={styles.controlBtn}
        >
          {isFullscreen ? (
            <Minimize2 size={16} color={colors.foreground} />
          ) : (
            <Maximize2 size={16} color={colors.foreground} />
          )}
        </Pressable>
        <Pressable
          onPress={() =>
            webViewRef.current?.injectJavaScript(
              'window.recenterDeliveryMap && window.recenterDeliveryMap(); true;',
            )
          }
          hitSlop={6}
          accessibilityLabel="Fokus ke rute"
          style={styles.controlBtn}
        >
          <Crosshair size={16} color={colors.foreground} />
        </Pressable>
      </View>

      <View style={[styles.legend, { bottom: bottomOffset }]}>
        <View style={styles.legendItem}>
          <Navigation size={11} color="#14532D" fill={colors.primary} />
          <Text style={styles.legendText}>Driver</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: colors.primary }]} />
          <Text style={styles.legendText}>Merchant</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#D97706' }]} />
          <Text style={styles.legendText}>Tujuan</Text>
        </View>
      </View>
    </View>
  );
}

export function DeliveryMap({
  driverLocation,
  stops,
  height = 360,
  showNavigationBanner = true,
}: {
  driverLocation: { latitude: number; longitude: number; heading?: number } | null;
  stops: readonly DeliveryMapStop[];
  height?: number;
  showNavigationBanner?: boolean;
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const insets = useSafeAreaInsets();

  return (
    <>
      <View style={[styles.container, { height }]}>
        {!fullscreen ? (
          <DeliveryMapCanvas
            driverLocation={driverLocation}
            stops={stops}
            showNavigationBanner={showNavigationBanner}
            isFullscreen={false}
            onToggleFullscreen={() => setFullscreen(true)}
          />
        ) : null}
      </View>

      <Modal
        visible={fullscreen}
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setFullscreen(false)}
      >
        <View style={[styles.modalWrap, { paddingTop: insets.top }]}>
          {fullscreen ? (
            <DeliveryMapCanvas
              driverLocation={driverLocation}
              stops={stops}
              showNavigationBanner={showNavigationBanner}
              isFullscreen
              onToggleFullscreen={() => setFullscreen(false)}
              topOffset={10}
              bottomOffset={Math.max(14, insets.bottom + 10)}
            />
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.muted,
    position: 'relative',
  },
  modalWrap: {
    flex: 1,
    backgroundColor: colors.card,
  },
  canvas: {
    flex: 1,
    position: 'relative',
  },
  webview: {
    flex: 1,
  },
  navBanner: {
    position: 'absolute',
    top: 8,
    left: 48,
    right: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: 'rgba(20, 83, 45, 0.93)',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  navBannerText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: colors.white,
  },
  navBannerMeta: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.88)',
  },
  mapControls: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    gap: 8,
  },
  controlBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legend: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 58,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.foreground,
  },
  fallback: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.muted,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  fallbackTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.foreground,
  },
  fallbackBody: {
    fontSize: 12,
    color: colors.mutedForeground,
    textAlign: 'center',
    lineHeight: 17,
  },
});
