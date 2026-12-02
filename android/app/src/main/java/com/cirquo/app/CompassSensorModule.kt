package com.cirquo.app

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import kotlin.math.abs
import kotlin.math.sqrt

class CompassSensorModule(
  private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext), SensorEventListener, LifecycleEventListener {

  private val sensorManager: SensorManager? =
    reactContext.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
  private val magnetometer: Sensor? =
    sensorManager?.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD)
  private val accelerometer: Sensor? =
    sensorManager?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
  private val rotationVector: Sensor? =
    sensorManager?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)

  private val gravity = FloatArray(3)
  private val geomagnetic = FloatArray(3)
  private val rotationMatrix = FloatArray(9)
  private val orientation = FloatArray(3)

  private var hasGravity = false
  private var hasGeomagnetic = false
  private var magnetometerAccuracy = SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM
  private var isListening = false
  private var isRegistered = false
  private var lastEmitMs = 0L
  private var lastAzimuth = Double.NaN

  init {
    reactContext.addLifecycleEventListener(this)
  }

  override fun getName(): String = NAME

  private fun hasRequiredSensors(): Boolean =
    (magnetometer != null && accelerometer != null) || rotationVector != null

  @ReactMethod
  fun isAvailable(promise: Promise) {
    promise.resolve(hasRequiredSensors())
  }

  @ReactMethod
  fun start(promise: Promise) {
    if (!hasRequiredSensors()) {
      promise.resolve(false)
      return
    }
    isListening = true
    registerSensors()
    promise.resolve(true)
  }

  @ReactMethod
  fun stop() {
    isListening = false
    unregisterSensors()
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required by React Native NativeEventEmitter.
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required by React Native NativeEventEmitter.
  }

  private fun registerSensors() {
    val manager = sensorManager ?: return
    if (isRegistered) return

    if (magnetometer != null && accelerometer != null) {
      manager.registerListener(this, magnetometer, SensorManager.SENSOR_DELAY_UI)
      manager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_UI)
      isRegistered = true
    } else if (rotationVector != null) {
      manager.registerListener(this, rotationVector, SensorManager.SENSOR_DELAY_UI)
      isRegistered = true
    }
  }

  private fun unregisterSensors() {
    if (!isRegistered) return
    sensorManager?.unregisterListener(this)
    isRegistered = false
    hasGravity = false
    hasGeomagnetic = false
  }

  override fun onSensorChanged(event: SensorEvent?) {
    if (event == null || !isListening) return

    var azimuthDeg: Double? = null
    var microTesla: Double? = null

    when (event.sensor.type) {
      Sensor.TYPE_ACCELEROMETER -> {
        if (!hasGravity) {
          System.arraycopy(event.values, 0, gravity, 0, 3)
          hasGravity = true
        } else {
          for (i in 0..2) {
            gravity[i] = gravity[i] + LOW_PASS_ALPHA * (event.values[i] - gravity[i])
          }
        }
      }
      Sensor.TYPE_MAGNETIC_FIELD -> {
        if (!hasGeomagnetic) {
          System.arraycopy(event.values, 0, geomagnetic, 0, 3)
          hasGeomagnetic = true
        } else {
          for (i in 0..2) {
            geomagnetic[i] =
              geomagnetic[i] + LOW_PASS_ALPHA * (event.values[i] - geomagnetic[i])
          }
        }
        microTesla = sqrt(
          (geomagnetic[0] * geomagnetic[0] +
            geomagnetic[1] * geomagnetic[1] +
            geomagnetic[2] * geomagnetic[2]).toDouble(),
        )
      }
      Sensor.TYPE_ROTATION_VECTOR -> {
        SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
        SensorManager.getOrientation(rotationMatrix, orientation)
        azimuthDeg = ((Math.toDegrees(orientation[0].toDouble()) + 360.0) % 360.0)
      }
    }

    if (azimuthDeg == null && hasGravity && hasGeomagnetic) {
      if (SensorManager.getRotationMatrix(rotationMatrix, null, gravity, geomagnetic)) {
        SensorManager.getOrientation(rotationMatrix, orientation)
        azimuthDeg = ((Math.toDegrees(orientation[0].toDouble()) + 360.0) % 360.0)
        if (microTesla == null) {
          microTesla = sqrt(
            (geomagnetic[0] * geomagnetic[0] +
              geomagnetic[1] * geomagnetic[1] +
              geomagnetic[2] * geomagnetic[2]).toDouble(),
          )
        }
      }
    }

    val heading = azimuthDeg ?: return
    val now = System.currentTimeMillis()
    val delta = if (lastAzimuth.isNaN()) 360.0 else abs(heading - lastAzimuth)
    val shortestDelta = if (delta > 180.0) 360.0 - delta else delta
    if (now - lastEmitMs < MIN_EMIT_INTERVAL_MS) return
    if (shortestDelta < MIN_DEGREE_DELTA && now - lastEmitMs < HEARTBEAT_INTERVAL_MS) return

    lastEmitMs = now
    lastAzimuth = heading

    if (!reactContext.hasActiveReactInstance()) return
    val payload = Arguments.createMap().apply {
      putDouble("azimuth", heading)
      putInt("accuracy", magnetometerAccuracy)
      if (microTesla != null) {
        putDouble("microTesla", microTesla)
      }
    }
    reactContext.emitDeviceEvent(EVENT_COMPASS_HEADING, payload)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
    if (sensor?.type == Sensor.TYPE_MAGNETIC_FIELD || sensor?.type == Sensor.TYPE_ROTATION_VECTOR) {
      magnetometerAccuracy = accuracy
    }
  }

  override fun onHostResume() {
    if (isListening) registerSensors()
  }

  override fun onHostPause() {
    unregisterSensors()
  }

  override fun onHostDestroy() {
    isListening = false
    unregisterSensors()
  }

  override fun invalidate() {
    isListening = false
    unregisterSensors()
    reactContext.removeLifecycleEventListener(this)
    super.invalidate()
  }

  companion object {
    const val NAME = "CompassSensor"
    private const val EVENT_COMPASS_HEADING = "CompassHeading"
    private const val LOW_PASS_ALPHA = 0.25f
    private const val MIN_EMIT_INTERVAL_MS = 100L
    private const val HEARTBEAT_INTERVAL_MS = 600L
    private const val MIN_DEGREE_DELTA = 1.0
  }
}
