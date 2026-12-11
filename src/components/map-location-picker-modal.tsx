import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Modal,
  Image,
  PanResponder,
  ActivityIndicator,
  TextInput,
  Alert,
  LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { parseCoordinatesFromMapLink, resolveMapsUrl } from '../services/api';

const TILE_SIZE = 256;
// Default center: Alexandria / Agami region
const DEFAULT_CENTER = { latitude: 31.1235, longitude: 29.7845 };

interface MapLocationPickerModalProps {
  visible: boolean;
  initialLatitude?: number | null;
  initialLongitude?: number | null;
  onSelectLocation: (latitude: number, longitude: number) => void;
  onClose: () => void;
}

function latLngToPixel(lat: number, lng: number, zoom: number) {
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clampedSin = Math.max(-0.9999, Math.min(0.9999, sinLat));
  const scale = Math.pow(2, zoom) * TILE_SIZE;
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + clampedSin) / (1 - clampedSin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function pixelToLatLng(px: number, py: number, zoom: number) {
  const scale = Math.pow(2, zoom) * TILE_SIZE;
  const rawLng = (px / scale) * 360 - 180;
  const longitude = ((rawLng + 540) % 360) - 180;
  const n = Math.PI - (2 * Math.PI * py) / scale;
  const rawLat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  const latitude = Math.max(-85, Math.min(85, rawLat));
  return { latitude, longitude };
}

export default function MapLocationPickerModal({
  visible,
  initialLatitude,
  initialLongitude,
  onSelectLocation,
  onClose,
}: MapLocationPickerModalProps) {
  const [center, setCenter] = useState<{ latitude: number; longitude: number }>(DEFAULT_CENTER);
  const [zoom, setZoom] = useState<number>(16);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [mapSize, setMapSize] = useState<{ width: number; height: number }>({ width: 360, height: 460 });
  const [mapType, setMapType] = useState<'m' | 'y'>('m');
  const [useOsmFallback, setUseOsmFallback] = useState(false);
  const [locating, setLocating] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);

  const centerRef = useRef(center);
  const zoomRef = useRef(zoom);
  const mapSizeRef = useRef(mapSize);

  useEffect(() => {
    centerRef.current = center;
  }, [center]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    mapSizeRef.current = mapSize;
  }, [mapSize]);

  useEffect(() => {
    if (!visible) return;
    setDragOffset({ x: 0, y: 0 });
    if (
      initialLatitude !== null &&
      initialLatitude !== undefined &&
      initialLongitude !== null &&
      initialLongitude !== undefined &&
      !isNaN(Number(initialLatitude)) &&
      !isNaN(Number(initialLongitude))
    ) {
      setCenter({ latitude: Number(initialLatitude), longitude: Number(initialLongitude) });
      setZoom(16);
      return;
    }

    // Try fast last-known GPS position if already permitted so the map starts near the user
    let mounted = true;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status === 'granted') {
          const last = await Location.getLastKnownPositionAsync();
          if (mounted && last?.coords) {
            setCenter({
              latitude: last.coords.latitude,
              longitude: last.coords.longitude,
            });
            setZoom(16);
          }
        }
      } catch (_) {}
    })();

    return () => {
      mounted = false;
    };
  }, [visible, initialLatitude, initialLongitude]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        setDragOffset({ x: 0, y: 0 });
      },
      onPanResponderMove: (_, gestureState) => {
        setDragOffset({ x: gestureState.dx, y: gestureState.dy });
      },
      onPanResponderRelease: (evt, gestureState) => {
        const curCenter = centerRef.current;
        const curZoom = zoomRef.current;
        const curSize = mapSizeRef.current;
        const centerPx = latLngToPixel(curCenter.latitude, curCenter.longitude, curZoom);
        const isTap = Math.abs(gestureState.dx) < 6 && Math.abs(gestureState.dy) < 6;

        if (isTap && curSize.width > 0 && curSize.height > 0) {
          const tapDx = evt.nativeEvent.locationX - curSize.width / 2;
          const tapDy = evt.nativeEvent.locationY - curSize.height / 2;
          setCenter(pixelToLatLng(centerPx.x + tapDx, centerPx.y + tapDy, curZoom));
        } else {
          setCenter(pixelToLatLng(centerPx.x - gestureState.dx, centerPx.y - gestureState.dy, curZoom));
        }
        setDragOffset({ x: 0, y: 0 });
      },
      onPanResponderTerminate: () => {
        setDragOffset({ x: 0, y: 0 });
      },
    })
  ).current;

  const tiles = useMemo(() => {
    const centerPx = latLngToPixel(center.latitude, center.longitude, zoom);
    const effectiveCenterX = centerPx.x - dragOffset.x;
    const effectiveCenterY = centerPx.y - dragOffset.y;
    const originX = effectiveCenterX - mapSize.width / 2;
    const originY = effectiveCenterY - mapSize.height / 2;

    const minTileX = Math.floor(originX / TILE_SIZE);
    const maxTileX = Math.floor((originX + mapSize.width) / TILE_SIZE);
    const minTileY = Math.floor(originY / TILE_SIZE);
    const maxTileY = Math.floor((originY + mapSize.height) / TILE_SIZE);
    const numTiles = Math.pow(2, zoom);

    const list: { key: string; url: string; left: number; top: number }[] = [];
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      if (ty < 0 || ty >= numTiles) continue;
      for (let tx = minTileX; tx <= maxTileX; tx++) {
        const wrappedX = ((tx % numTiles) + numTiles) % numTiles;
        const url = useOsmFallback
          ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${wrappedX}`
          : `https://mt1.google.com/vt/lyrs=${mapType}&x=${wrappedX}&y=${ty}&z=${zoom}&hl=ar`;
        list.push({
          key: `${zoom}-${wrappedX}-${ty}-${mapType}-${useOsmFallback ? 'osm' : 'g'}`,
          url,
          left: tx * TILE_SIZE - originX,
          top: ty * TILE_SIZE - originY,
        });
      }
    }
    return list;
  }, [center, zoom, dragOffset, mapSize, mapType, useOsmFallback]);

  const handleLocateMe = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('تم رفض الإذن', 'يرجى السماح بالوصول للموقع من إعدادات الهاتف، أو حرّك الخريطة يدوياً لاختيار موقعك.');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCenter({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
      setZoom(17);
    } catch (_) {
      Alert.alert('تنبيه', 'تعذر تحديد موقعك عبر GPS الآن، يمكنك تحريك الخريطة يدوياً ووضع الدبوس على موقعك.');
    } finally {
      setLocating(false);
    }
  };

  const handleSearchPlace = async () => {
    const q = searchText.trim();
    if (!q) return;

    // 1. Direct coordinates or Google Maps link
    const parsed = parseCoordinatesFromMapLink(q);
    if (parsed) {
      setCenter({ latitude: parsed.latitude, longitude: parsed.longitude });
      setZoom(17);
      return;
    }

    setSearching(true);
    try {
      if (q.includes('http://') || q.includes('https://') || q.includes('maps.app.goo.gl') || q.includes('goo.gl')) {
        const resolved = await resolveMapsUrl(q);
        if (resolved.success && resolved.latitude && resolved.longitude) {
          setCenter({ latitude: resolved.latitude, longitude: resolved.longitude });
          setZoom(17);
          return;
        }
      }

      // 2. Geocode neighborhood/street name in Egypt
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=eg&accept-language=ar&q=${encodeURIComponent(q)}`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'AbuEldahabMobileApp/1.0',
          },
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0 && data[0].lat && data[0].lon) {
          setCenter({ latitude: Number(data[0].lat), longitude: Number(data[0].lon) });
          setZoom(16);
          return;
        }
      }
      Alert.alert('لم يتم العثور على الموقع', 'جرّب كتابة اسم المنطقة أو الشارع بشكل أوضح، أو حرّك الخريطة يدوياً.');
    } catch (_) {
      Alert.alert('خطأ', 'تعذر البحث عن المكان الآن.');
    } finally {
      setSearching(false);
    }
  };

  const handleMapLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setMapSize({ width, height });
    }
  };

  const handleConfirm = () => {
    onSelectLocation(Number(center.latitude.toFixed(6)), Number(center.longitude.toFixed(6)));
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.headerBtn}>
            <MaterialIcons name="close" size={24} color="#1F1B13" />
          </TouchableOpacity>
          <View style={{ alignItems: 'flex-end', flex: 1 }}>
            <Text style={styles.headerTitle}>اختر موقع المحل على الخريطة</Text>
            <Text style={styles.headerSub}>حرّك الخريطة أو اضغط على المكان المطلوب</Text>
          </View>
        </View>

        {/* Search / Link Bar */}
        <View style={styles.searchRow}>
          <TouchableOpacity
            style={styles.searchGoBtn}
            onPress={handleSearchPlace}
            disabled={searching}
          >
            {searching ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <MaterialIcons name="search" size={20} color="#FFFFFF" />
            )}
          </TouchableOpacity>
          <TextInput
            style={styles.searchInput}
            placeholder="ابحث باسم المنطقة/الشارع أو الصق رابط خرائط..."
            value={searchText}
            onChangeText={setSearchText}
            onSubmitEditing={handleSearchPlace}
            placeholderTextColor="#75786E"
            returnKeyType="search"
          />
        </View>

        {/* Interactive Map Viewport */}
        <View style={styles.mapWrapper} onLayout={handleMapLayout} {...panResponder.panHandlers}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {tiles.map((t) => (
              <Image
                key={t.key}
                source={{ uri: t.url }}
                style={{
                  position: 'absolute',
                  left: t.left,
                  top: t.top,
                  width: TILE_SIZE,
                  height: TILE_SIZE,
                }}
                resizeMode="cover"
                onError={() => {
                  if (!useOsmFallback) setUseOsmFallback(true);
                }}
              />
            ))}
          </View>

          {/* Center Pin Marker */}
          <View style={styles.centerPinOverlay} pointerEvents="none">
            <View style={styles.pinBubble}>
              <MaterialIcons name="location-on" size={38} color="#BA1A1A" />
            </View>
            <View style={styles.pinShadow} />
          </View>

          {/* Coordinates Pill */}
          <View style={styles.coordsPill} pointerEvents="none">
            <MaterialIcons name="place" size={14} color="#2D3C1F" />
            <Text style={styles.coordsPillText}>
              {center.latitude.toFixed(5)}, {center.longitude.toFixed(5)}
            </Text>
          </View>

          {/* Map Controls (Zoom + Layer + My Location) */}
          <View style={styles.controlsColumn}>
            <TouchableOpacity
              style={styles.controlBtn}
              onPress={() => setZoom((z) => Math.min(19, z + 1))}
            >
              <MaterialIcons name="add" size={22} color="#1F1B13" />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.controlBtn}
              onPress={() => setZoom((z) => Math.max(10, z - 1))}
            >
              <MaterialIcons name="remove" size={22} color="#1F1B13" />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.controlBtn, mapType === 'y' && styles.controlBtnActive]}
              onPress={() => {
                setUseOsmFallback(false);
                setMapType((prev) => (prev === 'm' ? 'y' : 'm'));
              }}
            >
              <MaterialIcons name="layers" size={20} color={mapType === 'y' ? '#FFFFFF' : '#1F1B13'} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.gpsFloatingBtn} onPress={handleLocateMe} disabled={locating}>
              {locating ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <MaterialIcons name="my-location" size={20} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Bottom Confirm Footer */}
        <View style={styles.footer}>
          <TouchableOpacity style={styles.confirmBtn} onPress={handleConfirm} activeOpacity={0.85}>
            <MaterialIcons name="check-circle" size={20} color="#FFFFFF" />
            <Text style={styles.confirmBtnText}>تأكيد هذا الموقع</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF8F1',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAE1D5',
    gap: 10,
  },
  headerBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  headerSub: {
    fontSize: 11,
    color: '#75786E',
    marginTop: 2,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFF8F1',
    borderBottomWidth: 1,
    borderBottomColor: '#EAE1D5',
  },
  searchInput: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAE1D5',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#1F1B13',
    textAlign: 'right',
  },
  searchGoBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#2D3C1F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapWrapper: {
    flex: 1,
    backgroundColor: '#EAE1D5',
    overflow: 'hidden',
    position: 'relative',
  },
  centerPinOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBubble: {
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 6,
  },
  pinShadow: {
    width: 10,
    height: 5,
    borderRadius: 5,
    backgroundColor: 'rgba(0,0,0,0.28)',
    marginTop: -24,
  },
  coordsPill: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#D4EAB7',
    elevation: 3,
  },
  coordsPillText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#2D3C1F',
  },
  controlsColumn: {
    position: 'absolute',
    left: 14,
    bottom: 18,
    gap: 8,
  },
  controlBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#EAE1D5',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  controlBtnActive: {
    backgroundColor: '#2D3C1F',
    borderColor: '#2D3C1F',
  },
  gpsFloatingBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#2D3C1F',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  footer: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EAE1D5',
  },
  confirmBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2D3C1F',
    paddingVertical: 14,
    borderRadius: 16,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
});
