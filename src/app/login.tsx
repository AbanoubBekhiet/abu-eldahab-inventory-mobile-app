import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Image,
  Modal,
  FlatList,
  Pressable,
} from 'react-native';
import { MaterialIcons, FontAwesome } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import {
  loginCustomer,
  registerCustomer,
  setAuthToken,
  loadSavedAuthToken,
  fetchUserProfile,
  isAdminOrSubAdmin,
  fetchRegions,
  Region,
  getSettingsLogoUrl,
  parseCoordinatesFromMapLink,
  resolveMapsUrl,
  fetchAppSettings,
  AppSettingsData,
} from '../services/api';
import { makePhoneCall, openWhatsApp } from '../services/contact';
import MapLocationPickerModal from '../components/map-location-picker-modal';
import {
  getActiveAppMode,
  setActiveAppMode,
} from '../services/app-mode';
import { registerForPushNotificationsAsync } from '../services/fcm';

export default function LoginScreen() {
  const router = useRouter();
  const [authView, setAuthView] = useState<'choose' | 'login' | 'register'>('choose');
  const isRegister = authView === 'register';
  const [checkingSession, setCheckingSession] = useState(true);

  // Form fields
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);
  const [locationMode, setLocationMode] = useState<'gps' | 'map' | 'link'>('map');
  const [mapPickerVisible, setMapPickerVisible] = useState(false);
  const [mapsUrlInput, setMapsUrlInput] = useState('');
  const [resolvingLink, setResolvingLink] = useState(false);
  
  const [regions, setRegions] = useState<Region[]>([]);
  const [regionId, setRegionId] = useState<number | null>(null);
  const [regionModalVisible, setRegionModalVisible] = useState(false);
  const [forgotModalVisible, setForgotModalVisible] = useState(false);
  const [appSettings, setAppSettings] = useState<AppSettingsData | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(false);

  useEffect(() => {
    checkExistingSession();
    loadRegions();
  }, []);

  const loadRegions = async () => {
    const data = await fetchRegions();
    setRegions(data);
  };

  const openForgotPasswordModal = async () => {
    setForgotModalVisible(true);
    if (!appSettings) {
      setLoadingSettings(true);
      try {
        const settings = await fetchAppSettings();
        setAppSettings(settings);
      } finally {
        setLoadingSettings(false);
      }
    }
  };

  const switchAuthView = (target: 'choose' | 'login' | 'register') => {
    if (target === 'register' && authView !== 'register') {
      setName('');
      setShopName('');
      setPhone('');
      setAddress('');
      setLatitude(null);
      setLongitude(null);
      setRegionId(null);
      setMapsUrlInput('');
      setEmail('');
      setPassword('');
    } else if (target === 'login' && authView !== 'login') {
      setEmail('');
      setPassword('');
    }
    setAuthView(target);
  };

  const { manual } = useLocalSearchParams();

  const checkExistingSession = async () => {
    if (manual === '1') {
      setCheckingSession(false);
      return;
    }
    try {
      const token = await loadSavedAuthToken();
      if (token) {
        let user = null;
        try {
          user = await fetchUserProfile();
        } catch (e) {
          // Ignore network errors, if token exists we assume logged in for now if no fetch
        }
        if (user) {
          if (isAdminOrSubAdmin(user)) {
            const savedMode = await getActiveAppMode();
            if (savedMode === 'customer') {
              router.replace('/');
            } else {
              router.replace('/admin');
            }
          } else {
            router.replace('/');
          }
          return;
        }
      }
    } catch (error) {
      console.log('No existing session', error);
    }
    setCheckingSession(false);
  };

  // Get current native GPS location handler
  const handleGetLocation = async () => {
    setGettingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('تم رفض الإذن', 'يرجى السماح للتطبيق بإذن الوصول لموقع الـ GPS لربط عنوانك تلقائياً.');
        setGettingLocation(false);
        return;
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const lat = location.coords.latitude;
      const lng = location.coords.longitude;
      setLatitude(lat);
      setLongitude(lng);

      Alert.alert('تم التحديد بنجاح 📍', 'تم التقاط إحداثيات موقعك عبر GPS بنجاح!');
    } catch (error: any) {
      Alert.alert(
        'خدمة الموقع معطلة',
        'يرجى تفعيل خدمة الـ GPS في الهاتف، ثم اضغط على "حاول مرة أخرى".',
        [
          { text: 'إلغاء', style: 'cancel' },
          { text: 'حاول مرة أخرى', onPress: handleGetLocation }
        ]
      );
    } finally {
      setGettingLocation(false);
    }
  };

  const handleMapsUrlChange = (text: string) => {
    setMapsUrlInput(text);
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
      Alert.alert('تنبيه', 'يرجى إدخال رابط خرائط جوجل أولاً.');
      return;
    }
    const direct = parseCoordinatesFromMapLink(mapsUrlInput.trim());
    if (direct) {
      setLatitude(direct.latitude);
      setLongitude(direct.longitude);
      Alert.alert('تم استخراج الموقع 📍', 'تم تحديد الإحداثيات بنجاح!');
      return;
    }
    setResolvingLink(true);
    try {
      const res = await resolveMapsUrl(mapsUrlInput.trim());
      if (res.success && res.latitude && res.longitude) {
        setLatitude(res.latitude);
        setLongitude(res.longitude);
        Alert.alert('تم استخراج الموقع 📍', 'تم تحديد الإحداثيات من الرابط بنجاح!');
      } else {
        Alert.alert('تعذر استخراج الموقع', res.message || 'تأكد من صحة رابط خرائط جوجل.');
      }
    } catch (e: any) {
      Alert.alert('خطأ', e?.message || 'حدث خطأ أثناء فحص الرابط.');
    } finally {
      setResolvingLink(false);
    }
  };

  const handleSubmit = async () => {
    if (!password || (!isRegister && !email) || (isRegister && (!name || !phone))) {
      Alert.alert('تنبيه', 'يرجى إدخال جميع البيانات المطلوبة.');
      return;
    }
    if (isRegister && (!latitude || !longitude)) {
      Alert.alert('تنبيه', 'تحديد موقع المحل على الخريطة أو عبر GPS إلزامي لإتمام التسجيل.');
      return;
    }
    // Guard: detect if address looks like an email (common user mistake)
    if (isRegister && address && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.trim())) {
      Alert.alert(
        'تنبيه',
        'يبدو أنك أدخلت بريدًا إلكترونيًا في خانة العنوان. يرجى إدخال عنوانك التفصيلي في خانة "العنوان" والبريد الإلكتروني في الخانة المخصصة له.',
      );
      return;
    }

    setLoading(true);
    try {
      let fcmToken: string | null = null;
      try {
        fcmToken = await registerForPushNotificationsAsync();
      } catch (e) {
        console.warn('[Login] Could not get FCM token:', e);
      }
      let res;
      if (isRegister) {
        if (!regionId) {
          Alert.alert('تنبيه', 'يرجى اختيار المنطقة');
          setLoading(false);
          return;
        }
        res = await registerCustomer(name, phone, email, password, address, shopName, latitude, longitude, fcmToken, regionId);
        Alert.alert('تم بنجاح', 'تم إنشاء حسابك الجديد بنجاح!');
      } else {
        res = await loginCustomer(email, password, fcmToken);
        Alert.alert('مرحباً بك', 'تم تسجيل الدخول بنجاح!');
      }

      if (res && res.token) {
        setAuthToken(res.token);
      }

      const userObj = res?.user || res?.data?.user || (await fetchUserProfile());
      if (isAdminOrSubAdmin(userObj)) {
        await setActiveAppMode('admin');
        router.replace('/admin' as any);
      } else {
        await setActiveAppMode('customer');
        router.replace('/');
      }
    } catch (err: any) {
      Alert.alert('خطأ', err.message || 'فشل تسجيل الدخول. يرجى مراجعة البيانات.');
    } finally {
      setLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <SafeAreaView style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#2D3C1F" />
        <Text style={{ marginTop: 12, fontSize: 14, color: '#75786E', fontWeight: '600' }}>
          جاري التحقق من الجلسة...
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        style={styles.scrollContent}
        contentContainerStyle={styles.scrollContainer}
        showsVerticalScrollIndicator={false}
      >
        {/* FMCG Login Card */}
        <View style={styles.loginCard}>
          {/* Logo & Welcome Header */}
          <View style={styles.headerBox}>
            <Image
              source={require('../../assets/images/logo.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
            <Text style={styles.brandTitle}>أبو الدهب للمواد الاستهلاكية</Text>
            <Text style={styles.welcomeSubtitle}>
              {authView === 'choose'
                ? 'منصة التوزيع والجملة للخردوات والمنظفات والورقيات'
                : isRegister
                ? 'تسجيل متجر / عميل جديد'
                : 'تسجيل الدخول إلى حسابك'}
            </Text>
          </View>

          {authView === 'choose' ? (
            <View style={styles.chooseTabsContainer}>
              <TouchableOpacity
                style={styles.chooseTabPrimary}
                onPress={() => switchAuthView('login')}
                activeOpacity={0.85}
              >
                <View style={styles.chooseTabIconCircle}>
                  <MaterialIcons name="login" size={24} color="#2D3C1F" />
                </View>
                <View style={styles.chooseTabTexts}>
                  <Text style={styles.chooseTabPrimaryTitle}>مسجل قبل كده</Text>
                  <Text style={styles.chooseTabPrimarySub}>تسجيل الدخول بحسابك الحالي</Text>
                </View>
                <MaterialIcons name="arrow-back-ios" size={16} color="#FFFFFF" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.chooseTabSecondary}
                onPress={() => switchAuthView('register')}
                activeOpacity={0.85}
              >
                <View style={[styles.chooseTabIconCircle, { backgroundColor: '#D4EAB7' }]}>
                  <MaterialIcons name="person-add" size={24} color="#2D3C1F" />
                </View>
                <View style={styles.chooseTabTexts}>
                  <Text style={styles.chooseTabSecondaryTitle}>عميل جديد</Text>
                  <Text style={styles.chooseTabSecondarySub}>إنشاء حساب وتسجيل متجر جديد</Text>
                </View>
                <MaterialIcons name="arrow-back-ios" size={16} color="#2D3C1F" />
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Input Form */}
              <View style={styles.formContainer}>
            {isRegister && (
              <>
                {/* Shop Name Field */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>اسم المحل / المتجر</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="مثال: سوبر ماركت الأمل"
                    value={shopName}
                    onChangeText={setShopName}
                    placeholderTextColor="#75786E"
                  />
                </View>

                {/* Customer Full Name Field */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>اسم العميل بالكامل</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="مثال: أبانوب بخيت"
                    value={name}
                    onChangeText={setName}
                    placeholderTextColor="#75786E"
                  />
                </View>

                {/* Address Field */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>العنوان التفصيلي</Text>
                  <TextInput
                    style={[styles.input, { height: 70, textAlignVertical: 'top' }]}
                    placeholder="اكتب عنوانك بالتفصيل..."
                    value={address}
                    onChangeText={setAddress}
                    multiline
                    placeholderTextColor="#75786E"
                  />
                </View>

                {/* Region Selector */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>منطقة التوصيل *</Text>
                  <TouchableOpacity
                    style={[styles.input, { justifyContent: 'center' }]}
                    onPress={() => setRegionModalVisible(true)}
                  >
                    <Text style={{ color: regionId ? '#2D3C1F' : '#75786E', textAlign: 'right' }}>
                      {regionId ? regions.find(r => r.id === regionId)?.name : 'اختر المنطقة...'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Location Selection: Map Picker, GPS, or Maps Link */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>تحديد موقع المحل *</Text>

                  <View style={styles.locModeTabs}>
                    <TouchableOpacity
                      style={[styles.locModeTab, locationMode === 'map' && styles.locModeTabActive]}
                      onPress={() => setLocationMode('map')}
                    >
                      <MaterialIcons name="map" size={16} color={locationMode === 'map' ? '#FFFFFF' : '#2D3C1F'} />
                      <Text style={[styles.locModeTabText, locationMode === 'map' && styles.locModeTabTextActive]}>
                        من الخريطة
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.locModeTab, locationMode === 'gps' && styles.locModeTabActive]}
                      onPress={() => setLocationMode('gps')}
                    >
                      <MaterialIcons name="my-location" size={16} color={locationMode === 'gps' ? '#FFFFFF' : '#2D3C1F'} />
                      <Text style={[styles.locModeTabText, locationMode === 'gps' && styles.locModeTabTextActive]}>
                        موقعي الحالي
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.locModeTab, locationMode === 'link' && styles.locModeTabActive]}
                      onPress={() => setLocationMode('link')}
                    >
                      <MaterialIcons name="link" size={16} color={locationMode === 'link' ? '#FFFFFF' : '#2D3C1F'} />
                      <Text style={[styles.locModeTabText, locationMode === 'link' && styles.locModeTabTextActive]}>
                        رابط خرائط
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {locationMode === 'map' && (
                    <TouchableOpacity
                      style={[styles.bigGpsBtn, latitude && longitude ? styles.bigGpsBtnSuccess : null]}
                      onPress={() => setMapPickerVisible(true)}
                    >
                      <MaterialIcons name="add-location-alt" size={24} color="#FFFFFF" />
                      <Text style={styles.bigGpsBtnText}>
                        {latitude && longitude ? 'تغيير الموقع على الخريطة ✓' : 'اختيار الموقع على الخريطة *'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {locationMode === 'gps' && (
                    <TouchableOpacity
                      style={[styles.bigGpsBtn, latitude && longitude ? styles.bigGpsBtnSuccess : null]}
                      onPress={handleGetLocation}
                      disabled={gettingLocation}
                    >
                      {gettingLocation ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <MaterialIcons name="my-location" size={24} color="#FFFFFF" />
                          <Text style={styles.bigGpsBtnText}>
                            {latitude && longitude ? 'تم التقاط موقعك الحالي ✓' : 'التقاط موقعي الحالي (GPS) *'}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}

                  {locationMode === 'link' && (
                    <View style={{ gap: 8, marginTop: 6 }}>
                      <TextInput
                        style={[styles.input, { fontSize: 13 }]}
                        placeholder="https://maps.app.goo.gl/... أو 31.1234, 29.7890"
                        value={mapsUrlInput}
                        onChangeText={handleMapsUrlChange}
                        placeholderTextColor="#75786E"
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                      <TouchableOpacity
                        style={styles.resolveLinkBtn}
                        onPress={handleResolveMapsLink}
                        disabled={resolvingLink}
                      >
                        {resolvingLink ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.resolveLinkBtnText}>استخراج الموقع من الرابط</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  )}

                  {latitude && longitude ? (
                    <View style={styles.selectedLocBadge}>
                      <MaterialIcons name="check-circle" size={16} color="#166534" />
                      <Text style={styles.selectedLocText}>
                        تم تحديد الموقع ({latitude.toFixed(4)}, {longitude.toFixed(4)})
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* Location GPS Picker Field */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>رقم الهاتف *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="01XXXXXXXXX"
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    placeholderTextColor="#75786E"
                  />
                </View>
              </>
            )}

            {/* Email Field */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{isRegister ? 'البريد الإلكتروني (اختياري)' : 'رقم الهاتف أو البريد الإلكتروني'}</Text>
              <TextInput
                style={styles.input}
                placeholder="example@domain.com"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholderTextColor="#75786E"
              />
            </View>

            {/* Password Field */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                {!isRegister && (
                  <TouchableOpacity onPress={openForgotPasswordModal}>
                    <Text style={styles.forgotText}>نسيت كلمة السر؟</Text>
                  </TouchableOpacity>
                )}
                <Text style={styles.label}>كلمة السر</Text>
              </View>
              <TextInput
                style={styles.input}
                placeholder="••••••••"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholderTextColor="#75786E"
              />
              {!isRegister && (
                <TouchableOpacity
                  style={styles.forgotContactBanner}
                  onPress={openForgotPasswordModal}
                  activeOpacity={0.75}
                >
                  <MaterialIcons name="support-agent" size={18} color="#2D3C1F" />
                  <Text style={styles.forgotContactText}>
                    نسيت كلمة السر؟ كلم الإدارة تغيّرهالك (واتساب أو اتصال)
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Submit CTA Button */}
            <TouchableOpacity
              style={styles.submitBtn}
              onPress={handleSubmit}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.submitBtnText}>
                  {isRegister ? 'إنشاء حساب جديد' : 'تسجيل الدخول'}
                </Text>
              )}
            </TouchableOpacity>
          </View>

          {/* Toggle Register / Login mode */}
          <View style={styles.toggleFooter}>
            <TouchableOpacity onPress={() => switchAuthView(isRegister ? 'login' : 'register')}>
              <Text style={styles.toggleActionText}>
                {isRegister ? 'تسجيل الدخول' : 'إنشاء حساب جديد'}
              </Text>
            </TouchableOpacity>
            <Text style={styles.toggleText}>
              {isRegister ? 'لديك حساب بالفعل؟' : 'ليس لديك حساب؟'}
            </Text>
          </View>
            </>
          )}
        </View>

        {/* Brand Caption Footer */}
        <Text style={styles.brandCaption}>تطبيق أبو الدهب لتجارة الخردوات والمنظفات والورقيات بالجملة والتجزئة</Text>
      </ScrollView>

      {/* Region Picker Modal */}
      <Modal visible={regionModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>اختر منطقة التوصيل</Text>
            <FlatList
              data={regions}
              keyExtractor={(item) => item.id.toString()}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalItem}
                  onPress={() => {
                    setRegionId(item.id);
                    setRegionModalVisible(false);
                  }}
                >
                  <Text style={styles.modalItemText}>{item.name}</Text>
                </TouchableOpacity>
              )}
            />
            <TouchableOpacity
              style={styles.modalCloseButton}
              onPress={() => setRegionModalVisible(false)}
            >
              <Text style={styles.modalCloseButtonText}>إلغاء</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <MapLocationPickerModal
        visible={mapPickerVisible}
        initialLatitude={latitude}
        initialLongitude={longitude}
        onSelectLocation={(lat, lng) => {
          setLatitude(lat);
          setLongitude(lng);
        }}
        onClose={() => setMapPickerVisible(false)}
      />

      {/* Forgot Password -> Contact Admin Modal */}
      <Modal
        visible={forgotModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setForgotModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setForgotModalVisible(false)}>
          <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
            <View style={styles.forgotModalHeader}>
              <TouchableOpacity onPress={() => setForgotModalVisible(false)}>
                <MaterialIcons name="close" size={24} color="#1F1B13" />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { marginBottom: 0 }]}>تغيير كلمة السر</Text>
            </View>

            <Text style={styles.forgotModalSub}>
              كلم الإدارة لتغيير كلمة السر الخاصة بحسابك عبر الهاتف أو الواتساب على الأرقام المسجلة:
            </Text>

            {loadingSettings ? (
              <View style={{ paddingVertical: 28, alignItems: 'center' }}>
                <ActivityIndicator size="large" color="#2D3C1F" />
              </View>
            ) : !appSettings?.phone1 && !appSettings?.phone2 ? (
              <View style={styles.noNumbersBox}>
                <MaterialIcons name="phone-disabled" size={28} color="#75786E" />
                <Text style={styles.noNumbersText}>لا توجد أرقام تواصل مسجلة في الإعدادات حالياً.</Text>
              </View>
            ) : (
              <View style={{ gap: 12 }}>
                {Boolean(appSettings?.phone1) && (
                  <View style={styles.adminPhoneCard}>
                    <Text style={styles.adminPhoneLabel}>رقم الإدارة الرئيسي</Text>
                    <Text style={styles.adminPhoneValue}>{appSettings?.phone1}</Text>
                    <View style={styles.adminContactActions}>
                      <TouchableOpacity
                        style={styles.adminCallBtn}
                        onPress={() => makePhoneCall(appSettings?.phone1)}
                      >
                        <MaterialIcons name="phone" size={18} color="#FFFFFF" />
                        <Text style={styles.adminContactBtnText}>اتصال موبايل</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.adminWaBtn}
                        onPress={() =>
                          openWhatsApp(
                            appSettings?.phone1,
                            'مرحباً، نسيت كلمة السر الخاصة بحسابي في تطبيق أبو الدهب وأرجو المساعدة في تغييرها.'
                          )
                        }
                      >
                        <FontAwesome name="whatsapp" size={18} color="#FFFFFF" />
                        <Text style={styles.adminContactBtnText}>واتساب</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {Boolean(appSettings?.phone2) && (
                  <View style={styles.adminPhoneCard}>
                    <Text style={styles.adminPhoneLabel}>رقم الإدارة الإضافي</Text>
                    <Text style={styles.adminPhoneValue}>{appSettings?.phone2}</Text>
                    <View style={styles.adminContactActions}>
                      <TouchableOpacity
                        style={styles.adminCallBtn}
                        onPress={() => makePhoneCall(appSettings?.phone2)}
                      >
                        <MaterialIcons name="phone" size={18} color="#FFFFFF" />
                        <Text style={styles.adminContactBtnText}>اتصال موبايل</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.adminWaBtn}
                        onPress={() =>
                          openWhatsApp(
                            appSettings?.phone2,
                            'مرحباً، نسيت كلمة السر الخاصة بحسابي في تطبيق أبو الدهب وأرجو المساعدة في تغييرها.'
                          )
                        }
                      >
                        <FontAwesome name="whatsapp" size={18} color="#FFFFFF" />
                        <Text style={styles.adminContactBtnText}>واتساب</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            )}

            <TouchableOpacity
              style={styles.modalCloseButton}
              onPress={() => setForgotModalVisible(false)}
            >
              <Text style={styles.modalCloseButtonText}>إغلاق</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#dac291',
  },
  scrollContent: {
    flex: 1,
  },
  scrollContainer: {
    paddingHorizontal: 20,
    paddingVertical: 30,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100%',
  },
  loginCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 32,
    padding: 28,
    borderWidth: 1,
    borderColor: '#EAE1D5',
    elevation: 4,
    shadowColor: '#2D3C1F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
  },
  headerBox: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoImage: {
    width: 140,
    height: 140,
    borderRadius: 70,
    overflow: 'hidden',
    marginBottom: 12,
  },
  brandTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#498576',
    textAlign: 'center',
  },
  welcomeSubtitle: {
    fontSize: 12,
    color: '#75786E',
    marginTop: 4,
    textAlign: 'center',
  },
  formContainer: {
    width: '100%',
    gap: 16,
  },
  fieldGroup: {
    width: '100%',
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1F1B13',
    marginBottom: 6,
    textAlign: 'right',
  },
  forgotText: {
    fontSize: 12,
    color: '#2D3C1F',
    fontWeight: 'bold',
  },
  bigGpsBtn: {
    backgroundColor: '#2D3C1F',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 16,
    gap: 8,
    marginTop: 8,
    marginBottom: 8,
  },
  bigGpsBtnSuccess: {
    backgroundColor: '#4E6A34',
  },
  bigGpsBtnText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  locModeTabs: {
    flexDirection: 'row-reverse',
    gap: 6,
    marginBottom: 6,
  },
  locModeTab: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#FBF2E5',
    borderWidth: 1,
    borderColor: '#EAE1D5',
  },
  locModeTabActive: {
    backgroundColor: '#2D3C1F',
    borderColor: '#2D3C1F',
  },
  locModeTabText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#2D3C1F',
  },
  locModeTabTextActive: {
    color: '#FFFFFF',
  },
  resolveLinkBtn: {
    backgroundColor: '#455330',
    borderRadius: 14,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resolveLinkBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  selectedLocBadge: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  selectedLocText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#166534',
  },
  input: {
    backgroundColor: '#FBF2E5',
    borderWidth: 1,
    borderColor: '#EAE1D5',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 14,
    color: '#1F1B13',
    textAlign: 'right',
  },
  submitBtn: {
    backgroundColor: '#2D3C1F',
    borderRadius: 9999,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  toggleFooter: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 20,
  },
  toggleText: {
    fontSize: 13,
    color: '#75786E',
  },
  toggleActionText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#2D3C1F',
  },
  brandCaption: {
    textAlign: 'center',
    fontSize: 10,
    color: '#9A978F',
    marginTop: 32,
    marginBottom: 40,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    maxHeight: '80%',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1F1B13',
    textAlign: 'center',
    marginBottom: 16,
  },
  modalItem: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F4F3EF',
  },
  modalItemText: {
    fontSize: 16,
    color: '#2D3C1F',
    textAlign: 'center',
  },
  modalCloseButton: {
    marginTop: 16,
    paddingVertical: 12,
    backgroundColor: '#F4F3EF',
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCloseButtonText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#75786E',
  },
  chooseTabsContainer: {
    width: '100%',
    gap: 14,
    marginTop: 8,
    marginBottom: 8,
  },
  chooseTabPrimary: {
    width: '100%',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: '#2D3C1F',
    borderRadius: 20,
    padding: 18,
    gap: 14,
    elevation: 3,
  },
  chooseTabSecondary: {
    width: '100%',
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: '#FBF2E5',
    borderWidth: 1.5,
    borderColor: '#2D3C1F',
    borderRadius: 20,
    padding: 18,
    gap: 14,
  },
  chooseTabIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chooseTabTexts: {
    flex: 1,
    alignItems: 'flex-end',
  },
  chooseTabPrimaryTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  chooseTabPrimarySub: {
    fontSize: 12,
    color: '#D4EAB7',
    marginTop: 2,
  },
  chooseTabSecondaryTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#2D3C1F',
  },
  chooseTabSecondarySub: {
    fontSize: 12,
    color: '#75786E',
    marginTop: 2,
  },
  topAuthTabsWrapper: {
    width: '100%',
    gap: 8,
    marginBottom: 18,
  },
  topAuthTab: {
    width: '100%',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#FBF2E5',
    borderWidth: 1,
    borderColor: '#EAE1D5',
    alignItems: 'center',
  },
  topAuthTabActive: {
    backgroundColor: '#2D3C1F',
    borderColor: '#2D3C1F',
  },
  topAuthTabText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#2D3C1F',
  },
  topAuthTabTextActive: {
    color: '#FFFFFF',
  },
  forgotContactBanner: {
    marginTop: 8,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF4F1',
    borderWidth: 1,
    borderColor: '#D0E2D8',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  forgotContactText: {
    flex: 1,
    fontSize: 12,
    fontWeight: 'bold',
    color: '#2D3C1F',
    textAlign: 'right',
  },
  forgotModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  forgotModalSub: {
    fontSize: 13,
    color: '#75786E',
    textAlign: 'right',
    lineHeight: 20,
    marginBottom: 16,
  },
  noNumbersBox: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 8,
  },
  noNumbersText: {
    fontSize: 13,
    color: '#75786E',
    textAlign: 'center',
  },
  adminPhoneCard: {
    backgroundColor: '#FBF2E5',
    borderWidth: 1,
    borderColor: '#EAE1D5',
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  adminPhoneLabel: {
    fontSize: 12,
    color: '#75786E',
    fontWeight: 'bold',
    textAlign: 'right',
  },
  adminPhoneValue: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#1F1B13',
    textAlign: 'right',
  },
  adminContactActions: {
    flexDirection: 'row-reverse',
    gap: 10,
    marginTop: 4,
  },
  adminCallBtn: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#2D3C1F',
    paddingVertical: 10,
    borderRadius: 12,
  },
  adminWaBtn: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    paddingVertical: 10,
    borderRadius: 12,
  },
  adminContactBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
});
