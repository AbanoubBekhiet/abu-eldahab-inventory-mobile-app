import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  ScrollView,
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons, FontAwesome } from '@expo/vector-icons';
import * as Location from 'expo-location';

import {
  fetchRegions,
  updateCustomerOnServer,
  resolveMapsUrl,
  parseCoordinatesFromMapLink,
} from '../services/api';

export interface EditableCustomer {
  id: number | string;
  name: string;
  phone?: string;
  shop_name?: string;
  address?: string;
  region_id?: number | null;
  region?: string;
  category_of_place?: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  email?: string;
}

interface EditCustomerModalProps {
  visible: boolean;
  onClose: () => void;
  customer: EditableCustomer | null;
  onCustomerUpdated?: (updatedCustomer: any) => void;
}

export default function EditCustomerModal({
  visible,
  onClose,
  customer,
  onCustomerUpdated,
}: EditCustomerModalProps) {
  // Form fields
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [categoryOfPlace, setCategoryOfPlace] = useState('');
  const [regionId, setRegionId] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  // Location fields
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locationMode, setLocationMode] = useState<'gps' | 'link'>('gps');
  const [mapsUrlInput, setMapsUrlInput] = useState('');
  const [gettingGps, setGettingGps] = useState(false);
  const [resolvingLink, setResolvingLink] = useState(false);

  // Regions list
  const [regions, setRegions] = useState<any[]>([]);
  const [regionModalVisible, setRegionModalVisible] = useState(false);
  const [saving, setSaving] = useState(false);

  // Populate data when customer changes or modal opens
  useEffect(() => {
    if (customer && visible) {
      setName(customer.name || '');
      setShopName(customer.shop_name && customer.shop_name !== '—' ? customer.shop_name : '');
      setPhone(customer.phone && customer.phone !== '—' ? customer.phone : '');
      setAddress(customer.address && customer.address !== '—' ? customer.address : '');
      setCategoryOfPlace(
        customer.category_of_place && customer.category_of_place !== '—'
          ? customer.category_of_place
          : ''
      );
      setRegionId(customer.region_id ? Number(customer.region_id) : null);

      const lat = customer.latitude ? Number(customer.latitude) : null;
      const lng = customer.longitude ? Number(customer.longitude) : null;
      setLatitude(lat && !isNaN(lat) ? lat : null);
      setLongitude(lng && !isNaN(lng) ? lng : null);
      setMapsUrlInput('');
      setNewPassword('');
      setShowNewPassword(false);

      loadRegions();
    }
  }, [customer, visible]);

  const loadRegions = async () => {
    try {
      const regs = await fetchRegions();
      setRegions(regs || []);
    } catch (e) {
      console.error('Failed to load regions:', e);
    }
  };

  // Option 1: Get current GPS location
  const handleGetGpsLocation = async () => {
    setGettingGps(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'تم رفض الإذن',
          'يرجى السماح للتطبيق بإذن الوصول لموقع الـ GPS لالتقاط موقعك الحالي.'
        );
        setGettingGps(false);
        return;
      }

      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      setLatitude(loc.coords.latitude);
      setLongitude(loc.coords.longitude);
      Alert.alert(
        'تم التقاط الموقع بنجاح 📍',
        `تم تحديد إحداثيات موقعك الحالي عبر GPS:\n${loc.coords.latitude.toFixed(5)}, ${loc.coords.longitude.toFixed(5)}`
      );
    } catch (error: any) {
      Alert.alert(
        'خدمة الموقع معطلة',
        'يرجى التأكد من تفعيل خدمة الـ GPS في الهاتف والمحاولة مرة أخرى.',
        [
          { text: 'إلغاء', style: 'cancel' },
          { text: 'حاول مرة أخرى', onPress: handleGetGpsLocation },
        ]
      );
    } finally {
      setGettingGps(false);
    }
  };

  // Option 2: Parse or resolve Maps URL
  const handleUrlInputChange = (text: string) => {
    setMapsUrlInput(text);
    // Instant client-side check
    if (text.trim()) {
      const parsed = parseCoordinatesFromMapLink(text.trim());
      if (parsed) {
        setLatitude(parsed.latitude);
        setLongitude(parsed.longitude);
      }
    }
  };

  const handleResolveMapsLink = async () => {
    if (!mapsUrlInput.trim()) {
      Alert.alert('تنبيه', 'يرجى وضع رابط موقع خرائط جوجل أولاً.');
      return;
    }

    // Try client-side regex first
    const clientCoords = parseCoordinatesFromMapLink(mapsUrlInput.trim());
    if (clientCoords) {
      setLatitude(clientCoords.latitude);
      setLongitude(clientCoords.longitude);
      Alert.alert(
        'تم استخراج الإحداثيات بنجاح 🎯',
        `خط العرض: ${clientCoords.latitude.toFixed(5)}\nخط الطول: ${clientCoords.longitude.toFixed(5)}`
      );
      return;
    }

    // Try server-side redirect resolution
    setResolvingLink(true);
    try {
      const res = await resolveMapsUrl(mapsUrlInput.trim());
      if (res.success && res.latitude && res.longitude) {
        setLatitude(res.latitude);
        setLongitude(res.longitude);
        Alert.alert(
          'تم استخراج الإحداثيات بنجاح 🎯',
          `خط العرض: ${res.latitude.toFixed(5)}\nخط الطول: ${res.longitude.toFixed(5)}`
        );
      } else {
        Alert.alert(
          'تعذر استخراج الموقع',
          res.message || 'لم نتمكن من قراءة الإحداثيات من هذا الرابط. يرجى التأكد من صحة الرابط أو إدخال الإحداثيات بالشكل: 30.1234, 31.5678'
        );
      }
    } catch (err: any) {
      Alert.alert('خطأ', err.message || 'حدث خطأ أثناء فحص الرابط');
    } finally {
      setResolvingLink(false);
    }
  };

  // Open in Google Maps to preview
  const handleOpenInMaps = () => {
    if (latitude && longitude) {
      const url = `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
      Linking.openURL(url).catch(() => {
        Alert.alert('خطأ', 'تعذر فتح خرائط جوجل.');
      });
    }
  };

  // Clear location
  const handleClearLocation = () => {
    setLatitude(null);
    setLongitude(null);
    setMapsUrlInput('');
  };

  // Submit update
  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('تنبيه', 'اسم العميل مطلوب.');
      return;
    }
    if (!phone.trim()) {
      Alert.alert('تنبيه', 'رقم الهاتف مطلوب.');
      return;
    }
    if (newPassword.trim() && newPassword.trim().length < 6) {
      Alert.alert('تنبيه', 'كلمة السر الجديدة يجب أن لا تقل عن 6 أحرف.');
      return;
    }
    if (!customer?.id) return;

    setSaving(true);
    try {
      const payload: any = {
        name: name.trim(),
        phone: phone.trim(),
        phone_number: phone.trim(),
        shop_name: shopName.trim() || undefined,
        address: address.trim() || undefined,
        category_of_place: categoryOfPlace.trim() || undefined,
        region_id: regionId || null,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
      };
      if (newPassword.trim()) {
        payload.password = newPassword.trim();
      }

      if (mapsUrlInput.trim() && (!latitude || !longitude)) {
        payload.location_url = mapsUrlInput.trim();
      }

      const res = await updateCustomerOnServer(customer.id, payload);

      if (res.success) {
        Alert.alert('تم بنجاح 🌟', res.message || 'تم تحديث بيانات العميل والموقع بنجاح!');
        if (onCustomerUpdated) {
          onCustomerUpdated(res.customer || {
            ...customer,
            name: payload.name,
            phone: payload.phone,
            shop_name: payload.shop_name,
            address: payload.address,
            region_id: payload.region_id,
            region: regions.find((r) => r.id === payload.region_id)?.name || customer.region,
            latitude: payload.latitude,
            longitude: payload.longitude,
            category_of_place: payload.category_of_place,
          });
        }
        onClose();
      } else {
        Alert.alert('خطأ', res.message || 'فشل تحديث بيانات العميل');
      }
    } catch (e: any) {
      Alert.alert('خطأ', e.message || 'حدث خطأ أثناء حفظ البيانات');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.modalContainer}>
        {/* Header */}
        <View style={styles.modalHeader}>
          <TouchableOpacity onPress={onClose} style={styles.iconBtn}>
            <MaterialIcons name="close" size={24} color="#1F1B13" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>تعديل بيانات العميل والموقع</Text>
          <View style={{ width: 36 }} />
        </View>

        <ScrollView
          style={styles.scrollContent}
          contentContainerStyle={styles.scrollContentContainer}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Customer Basic Info Card */}
          <View style={styles.formCard}>
            <Text style={styles.cardTitle}>البيانات الأساسية 👤</Text>

            {/* Customer Full Name */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>اسم العميل بالكامل *</Text>
              <TextInput
                style={styles.input}
                placeholder="اسم العميل..."
                value={name}
                onChangeText={setName}
                placeholderTextColor="#9A978F"
              />
            </View>

            {/* Shop Name */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>اسم المحل / المزرعة / النشاط</Text>
              <TextInput
                style={styles.input}
                placeholder="مثال: سوبر ماركت الأمل"
                value={shopName}
                onChangeText={setShopName}
                placeholderTextColor="#9A978F"
              />
            </View>

            {/* Phone */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>رقم الهاتف *</Text>
              <TextInput
                style={styles.input}
                placeholder="01XXXXXXXXX"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                placeholderTextColor="#9A978F"
              />
            </View>

            {/* Address */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>العنوان التفصيلي</Text>
              <TextInput
                style={[styles.input, { height: 60, textAlignVertical: 'top' }]}
                placeholder="اكتب العنوان بالتفصيل..."
                value={address}
                onChangeText={setAddress}
                multiline
                placeholderTextColor="#9A978F"
              />
            </View>

            {/* Delivery Region */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>منطقة التوصيل</Text>
              <TouchableOpacity
                style={[styles.input, { justifyContent: 'center' }]}
                onPress={() => setRegionModalVisible(true)}
              >
                <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ color: regionId ? '#1F1B13' : '#75786E', fontSize: 14 }}>
                    {regionId
                      ? regions.find((r) => r.id === regionId)?.name || 'منطقة محددة'
                      : '-- بدون منطقة --'}
                  </Text>
                  <MaterialIcons name="arrow-drop-down" size={24} color="#75786E" />
                </View>
              </TouchableOpacity>
            </View>

            {/* Category of place */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>تصنيف النشاط (اختياري)</Text>
              <TextInput
                style={styles.input}
                placeholder="مثال: سوبر ماركت، جملة، قطاعي..."
                value={categoryOfPlace}
                onChangeText={setCategoryOfPlace}
                placeholderTextColor="#9A978F"
              />
            </View>

            {/* Optional New Password */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>كلمة سر جديدة للعميل (اختياري)</Text>
              <View style={{ position: 'relative', justifyContent: 'center' }}>
                <TextInput
                  style={[styles.input, { paddingLeft: 44 }]}
                  placeholder="اتركه فارغاً للإبقاء على كلمة السر الحالية"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry={!showNewPassword}
                  autoCapitalize="none"
                  placeholderTextColor="#9A978F"
                />
                <TouchableOpacity
                  onPress={() => setShowNewPassword((prev) => !prev)}
                  style={{ position: 'absolute', left: 12, padding: 4 }}
                >
                  <MaterialIcons
                    name={showNewPassword ? 'visibility-off' : 'visibility'}
                    size={20}
                    color="#75786E"
                  />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Location & GPS Card */}
          <View style={styles.formCard}>
            <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <MaterialIcons name="add-location-alt" size={20} color="#2D3C1F" />
              <Text style={styles.cardTitle}>تحديث اللوكيشن والموقع 📍</Text>
            </View>
            <Text style={styles.cardSub}>
              اختر إحدى الطريقتين: إما تحديد الموقع بناءً على موقعك الحالي، أو لصق رابط الموقع من خرائط جوجل.
            </Text>

            {/* Segmented Mode Selector */}
            <View style={styles.modeTabs}>
              <TouchableOpacity
                style={[styles.modeTab, locationMode === 'gps' && styles.modeTabActive]}
                onPress={() => setLocationMode('gps')}
              >
                <MaterialIcons
                  name="my-location"
                  size={18}
                  color={locationMode === 'gps' ? '#FFFFFF' : '#2D3C1F'}
                />
                <Text
                  style={[
                    styles.modeTabText,
                    locationMode === 'gps' && styles.modeTabTextActive,
                  ]}
                >
                  موقعي الحالي (GPS)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modeTab, locationMode === 'link' && styles.modeTabActive]}
                onPress={() => setLocationMode('link')}
              >
                <MaterialIcons
                  name="link"
                  size={18}
                  color={locationMode === 'link' ? '#FFFFFF' : '#2D3C1F'}
                />
                <Text
                  style={[
                    styles.modeTabText,
                    locationMode === 'link' && styles.modeTabTextActive,
                  ]}
                >
                  رابط خرائط جوجل
                </Text>
              </TouchableOpacity>
            </View>

            {/* Mode 1: GPS Content */}
            {locationMode === 'gps' ? (
              <View style={styles.locationSection}>
                <TouchableOpacity
                  style={[
                    styles.gpsBtn,
                    latitude && longitude ? styles.gpsBtnSuccess : null,
                  ]}
                  onPress={handleGetGpsLocation}
                  disabled={gettingGps}
                  activeOpacity={0.8}
                >
                  {gettingGps ? (
                    <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.gpsBtnText}>جاري التقاط إحداثيات GPS...</Text>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}>
                      <MaterialIcons name="my-location" size={22} color="#FFFFFF" />
                      <Text style={styles.gpsBtnText}>
                        {latitude && longitude
                          ? 'إعادة التقاط موقعي الحالي (GPS)'
                          : 'التقاط موقعي الحالي الآن (GPS) 📍'}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
                <Text style={styles.tipText}>
                  💡 قف عند محل العميل واضغط على الزر لالتقاط موقعه بدقة وتخزينه.
                </Text>
              </View>
            ) : (
              /* Mode 2: Link Content */
              <View style={styles.locationSection}>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>رابط خرائط جوجل أو الإحداثيات</Text>
                  <TextInput
                    style={[styles.input, { height: 48, fontSize: 13 }]}
                    placeholder="https://maps.app.goo.gl/... أو 30.1234, 31.5678"
                    value={mapsUrlInput}
                    onChangeText={handleUrlInputChange}
                    placeholderTextColor="#9A978F"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>

                <TouchableOpacity
                  style={styles.resolveBtn}
                  onPress={handleResolveMapsLink}
                  disabled={resolvingLink}
                  activeOpacity={0.8}
                >
                  {resolvingLink ? (
                    <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.resolveBtnText}>جاري استخراج الإحداثيات...</Text>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
                      <MaterialIcons name="search" size={18} color="#FFFFFF" />
                      <Text style={styles.resolveBtnText}>فحص واستخراج الإحداثيات من الرابط</Text>
                    </View>
                  )}
                </TouchableOpacity>
                <Text style={styles.tipText}>
                  💡 يمكنك لصق أي رابط مشاركة من Google Maps أو لصق إحداثيات خط الطول والعرض مباشرة.
                </Text>
              </View>
            )}

            {/* Currently Selected Location Badge */}
            {latitude && longitude ? (
              <View style={styles.currentLocBadge}>
                <View style={{ flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8, flex: 1 }}>
                    <MaterialIcons name="check-circle" size={20} color="#166534" />
                    <View>
                      <Text style={styles.locBadgeTitle}>تم تحديد موقع العميل بنجاح ✓</Text>
                      <Text style={styles.locBadgeCoords}>
                        {latitude.toFixed(5)}, {longitude.toFixed(5)}
                      </Text>
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity
                      style={styles.locActionBtn}
                      onPress={handleOpenInMaps}
                    >
                      <MaterialIcons name="map" size={16} color="#0066CC" />
                      <Text style={styles.locActionBtnText}>معاينة</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.locActionBtn, { borderColor: '#FCA5A5' }]}
                      onPress={handleClearLocation}
                    >
                      <MaterialIcons name="delete-outline" size={16} color="#DC2626" />
                      <Text style={[styles.locActionBtnText, { color: '#DC2626' }]}>مسح</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.noLocBadge}>
                <MaterialIcons name="location-off" size={18} color="#9A978F" />
                <Text style={styles.noLocText}>لم يتم تحديد موقع GPS لهذا العميل حتى الآن</Text>
              </View>
            )}
          </View>

          {/* Action Buttons */}
          <View style={styles.actionsContainer}>
            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.7 }]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }}>
                  <MaterialIcons name="check" size={20} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>حفظ التعديلات</Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={saving}>
              <Text style={styles.cancelBtnText}>إلغاء</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>

        {/* Region Selection Modal */}
        <Modal
          visible={regionModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setRegionModalVisible(false)}
        >
          <Pressable
            style={styles.regionModalOverlay}
            onPress={() => setRegionModalVisible(false)}
          >
            <View style={styles.regionModalCard}>
              <View style={styles.regionModalHeader}>
                <Text style={styles.regionModalTitle}>اختر منطقة التوصيل</Text>
                <TouchableOpacity onPress={() => setRegionModalVisible(false)}>
                  <MaterialIcons name="close" size={22} color="#1F1B13" />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 320 }}>
                <TouchableOpacity
                  style={[styles.regionItem, !regionId && styles.regionItemActive]}
                  onPress={() => {
                    setRegionId(null);
                    setRegionModalVisible(false);
                  }}
                >
                  <Text style={[styles.regionItemText, !regionId && styles.regionItemTextActive]}>
                    -- بدون منطقة --
                  </Text>
                </TouchableOpacity>

                {regions.map((reg) => (
                  <TouchableOpacity
                    key={reg.id}
                    style={[styles.regionItem, regionId === reg.id && styles.regionItemActive]}
                    onPress={() => {
                      setRegionId(reg.id);
                      setRegionModalVisible(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.regionItemText,
                        regionId === reg.id && styles.regionItemTextActive,
                      ]}
                    >
                      {reg.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
    backgroundColor: '#FAF9F6',
  },
  modalHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAE8E2',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  iconBtn: {
    padding: 6,
    borderRadius: 8,
  },
  scrollContent: {
    flex: 1,
  },
  scrollContentContainer: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EAE8E2',
    gap: 12,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1F1B13',
    textAlign: 'right',
  },
  cardSub: {
    fontSize: 12,
    color: '#75786E',
    textAlign: 'right',
    lineHeight: 18,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#556052',
    textAlign: 'right',
  },
  input: {
    backgroundColor: '#F8F6F1',
    borderWidth: 1,
    borderColor: '#EAE8E2',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1F1B13',
    textAlign: 'right',
  },
  modeTabs: {
    flexDirection: 'row-reverse',
    backgroundColor: '#F0ECE1',
    borderRadius: 12,
    padding: 4,
    marginTop: 4,
    gap: 6,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 10,
    gap: 6,
  },
  modeTabActive: {
    backgroundColor: '#2D3C1F',
  },
  modeTabText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#2D3C1F',
  },
  modeTabTextActive: {
    color: '#FFFFFF',
  },
  locationSection: {
    marginTop: 6,
    gap: 10,
  },
  gpsBtn: {
    backgroundColor: '#2D3C1F',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 12,
  },
  gpsBtnSuccess: {
    backgroundColor: '#1E6F43',
  },
  gpsBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  resolveBtn: {
    backgroundColor: '#3E5C46',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
  },
  resolveBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  tipText: {
    fontSize: 11,
    color: '#75786E',
    textAlign: 'right',
    lineHeight: 16,
  },
  currentLocBadge: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 12,
    padding: 12,
    marginTop: 6,
  },
  locBadgeTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#166534',
    textAlign: 'right',
  },
  locBadgeCoords: {
    fontSize: 12,
    color: '#15803D',
    textAlign: 'right',
    marginTop: 2,
  },
  locActionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  locActionBtnText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#0066CC',
  },
  noLocBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F5F5F4',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E7E5E4',
  },
  noLocText: {
    fontSize: 12,
    color: '#78716C',
  },
  actionsContainer: {
    flexDirection: 'row-reverse',
    gap: 12,
    marginTop: 8,
  },
  saveBtn: {
    flex: 2,
    backgroundColor: '#2E5A44',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2E5A44',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 3,
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAE8E2',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    color: '#75786E',
    fontSize: 15,
    fontWeight: 'bold',
  },
  regionModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  regionModalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    width: '100%',
    padding: 16,
    borderWidth: 1,
    borderColor: '#EAE8E2',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 6,
  },
  regionModalHeader: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EAE8E2',
    marginBottom: 8,
  },
  regionModalTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  regionItem: {
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 4,
  },
  regionItemActive: {
    backgroundColor: '#EEF4F1',
  },
  regionItemText: {
    fontSize: 14,
    color: '#1F1B13',
    textAlign: 'right',
  },
  regionItemTextActive: {
    color: '#2E5A44',
    fontWeight: 'bold',
  },
});
