import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialIcons } from '@expo/vector-icons';
import MobileFooterNav from '../components/mobile-footer';
import {
  getCartItems,
  updateCartItemQty,
  removeCartItem,
  clearCart,
  placeCustomerOrder,
  CartItem,
  fetchUserProfile,
  User,
} from '../services/api';
import { AppImage } from '../components/app-image';
import { useRoleGuard } from '../hooks/useRoleGuard';

const CART_NOTES_STORAGE_KEY = 'cart_delivery_notes';

export default function CartScreen() {
  useRoleGuard('customer');
  const router = useRouter();
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [userProfile, setUserProfile] = useState<User | null>(null);

  // Load saved delivery notes from local AsyncStorage
  const loadSavedNotes = async () => {
    try {
      const saved = await AsyncStorage.getItem(CART_NOTES_STORAGE_KEY);
      if (saved !== null) {
        setNotes(saved);
      }
    } catch (e) {}
  };

  const handleNotesChange = (text: string) => {
    setNotes(text);
    AsyncStorage.setItem(CART_NOTES_STORAGE_KEY, text).catch(() => {});
  };

  useFocusEffect(
    useCallback(() => {
      loadRealCart();
      loadSavedNotes();
    }, [])
  );

  const loadRealCart = async () => {
    setLoading(true);
    try {
      const [items, user] = await Promise.all([
        getCartItems(),
        fetchUserProfile()
      ]);
      setCartItems(items);
      setUserProfile(user);
    } catch (e) {
      setCartItems([]);
    } finally {
      setLoading(false);
    }
  };

  const subtotal = cartItems.reduce((sum, i) => sum + (Number(i.price) || 0) * i.quantity, 0);
  const totalItemsCount = cartItems.length;

  const handleUpdateQuantity = async (productId: number, delta: number) => {
    const item = cartItems.find((i) => Number(i.product_id) === productId);
    if (delta > 0 && item && item.max_app_order_quantity) {
      const maxLimitNum = Number(item.max_app_order_quantity);
      if (maxLimitNum > 0 && item.quantity >= maxLimitNum) {
        Toast.show({
          type: 'error',
          text1: 'حد الكمية المسموحة',
          text2: `عذراً، أقصى كمية مسموح بشرائها لهذا المنتج هي ${maxLimitNum} قطعة فقط.`
        });
        return;
      }
    }
    const updated = await updateCartItemQty(productId, delta);
    setCartItems(updated);
    if (delta > 0) {
      Toast.show({ type: 'success', text1: 'السلة', text2: 'تم زيادة الكمية' });
    } else {
      Toast.show({ type: 'info', text1: 'السلة', text2: 'تم إنقاص الكمية' });
    }
  };

  const handleRemoveItem = async (productId: number) => {
    const updated = await removeCartItem(productId);
    setCartItems(updated);
    Toast.show({ type: 'info', text1: 'السلة', text2: 'تم إزالة المنتج من السلة' });
  };

  const handleCheckout = async () => {
    if (cartItems.length === 0) return;
    setSubmitting(true);
    try {
      // Validate region limits
      if (userProfile && userProfile.region) {
        if (userProfile.region.min_order_total > 0 && subtotal < userProfile.region.min_order_total) {
          Toast.show({ type: 'error', text1: 'الحد الأدنى للطلب', text2: `الحد الأدنى لقيمة الطلب لمنطقتك هو ${userProfile.region.min_order_total} ج.م` });
          setSubmitting(false);
          return;
        }
        if (userProfile.region.min_products_count > 0 && cartItems.length < userProfile.region.min_products_count) {
          Toast.show({ type: 'error', text1: 'الحد الأدنى للمنتجات', text2: `الحد الأدنى لعدد المنتجات لمنطقتك هو ${userProfile.region.min_products_count} صنف` });
          setSubmitting(false);
          return;
        }
      }

      const itemsPayload = cartItems.map((i) => ({
        product_id: i.product_id,
        quantity: i.quantity,
        unit_price: Number(i.price) || 0,
        is_offer: Boolean(i.is_offer),
      }));

      await placeCustomerOrder(itemsPayload, notes || 'طلب خردوات ومنظفات وورقيات عبر التطبيق');
      await clearCart();
      await AsyncStorage.removeItem(CART_NOTES_STORAGE_KEY).catch(() => {});
      setNotes('');
      setCartItems([]);
      setOrderSuccess(true);
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'خطأ', text2: e.message || 'حدث خطأ أثناء تنفيذ الطلب. يرجى المحاولة لاحقاً.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* FMCG Top Bar */}
      <View style={styles.topAppBar}>
        <Text style={styles.brandTitle}>أبو الدهب - السلة</Text>
      </View>

      <ScrollView style={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Page Title & Count Badge */}
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <MaterialIcons name="arrow-forward-ios" size={20} color="#1F1B13" />
          </TouchableOpacity>
          <Text style={styles.pageTitle}>سلة المشتريات</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{totalItemsCount} عناصر</Text>
          </View>
        </View>

        {/* Region Limits Banner */}
        {userProfile?.region && (userProfile.region.min_order_total > 0 || userProfile.region.min_products_count > 0) && (
          <View style={styles.limitsBanner}>
            <MaterialIcons name="info-outline" size={20} color="#856015" />
            <View style={styles.limitsTextContainer}>
              {userProfile.region.min_order_total > 0 && (
                <Text style={styles.limitsText}>الحد الأدنى للطلب: {userProfile.region.min_order_total} ج.م</Text>
              )}
              {userProfile.region.min_products_count > 0 && (
                <Text style={styles.limitsText}>الحد الأدنى للأصناف: {userProfile.region.min_products_count} صنف</Text>
              )}
            </View>
          </View>
        )}

        {loading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color="#2D3C1F" />
            <Text style={styles.loadingText}>جاري تحميل السلة...</Text>
          </View>
        ) : orderSuccess ? (
          <View style={styles.centerContainer}>
            <MaterialIcons name="check-circle" size={54} color="#2D3C1F" />
            <Text style={styles.successTitle}>تم إرسال طلبك بنجاح!</Text>
            <Text style={styles.successSub}>
              سيقوم فريق العمل بتجهيز طلبك والتواصل معك فوراً للتسليم.
            </Text>
            <TouchableOpacity style={styles.homeBtn} onPress={() => router.push('/')}>
              <Text style={styles.homeBtnText}>العودة للرئيسية</Text>
            </TouchableOpacity>
          </View>
        ) : cartItems.length === 0 ? (
          <View style={styles.centerContainer}>
            <MaterialIcons name="shopping-cart" size={54} color="#75786E" />
            <Text style={styles.emptyTitle}>سلة التسوق فارغة حالياً</Text>
            <Text style={styles.emptySub}>
              تصفح الخردوات والمنظفات والورقيات في المتجر وأضف مشترياتك للسلة.
            </Text>
            <TouchableOpacity style={styles.homeBtn} onPress={() => router.push('/')}>
              <Text style={styles.homeBtnText}>تصفح المنتجات الآن</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Real Cart Items List */}
            <View style={styles.cartList}>
              {cartItems.map((item) => (
                <View key={item.id} style={styles.cartCard}>
                  {/* Left Side (Trash icon & Stepper) */}
                  <View style={styles.cardLeftCol}>
                    <Text style={styles.cardPrice}>{(Number(item.price) * item.quantity).toFixed(2)} ج.م</Text>
                    <View style={styles.stepperAndTrashRow}>
                      <TouchableOpacity style={styles.trashBtn} onPress={() => handleRemoveItem(item.product_id)}>
                        <MaterialIcons name="delete-outline" size={20} color="#BA1A1A" />
                      </TouchableOpacity>

                      <View style={styles.stepperContainer}>
                        <TouchableOpacity
                          style={styles.stepperBtn}
                          onPress={() => handleUpdateQuantity(item.product_id, 1)}
                        >
                          <MaterialIcons name="add" size={14} color="#1F1B13" />
                        </TouchableOpacity>
                        <Text style={styles.stepperNumber}>{item.quantity}</Text>
                        <TouchableOpacity
                          style={styles.stepperBtn}
                          onPress={() => handleUpdateQuantity(item.product_id, -1)}
                        >
                          <MaterialIcons name="remove" size={14} color="#1F1B13" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>

                  {/* Right Side (Info & Image) */}
                  <View style={styles.cardRightCol}>
                    <View style={styles.itemInfo}>
                      <Text style={styles.itemTitle}>{item.name}</Text>
                      {item.is_offer ? (
                        <View style={styles.offerBadge}>
                          <Text style={styles.offerBadgeText}>عرض خاص</Text>
                        </View>
                      ) : null}
                      <Text style={styles.itemVariant}>{item.category_name || 'خردوات ومنظفات وورقيات'}</Text>
                    </View>

                    <AppImage
                      uri={item.image_url}
                      style={styles.itemImage}
                      iconName="shopping-basket"
                      iconSize={28}
                    />
                  </View>
                </View>
              ))}
            </View>

            {/* Order Notes */}
            <View style={styles.notesSection}>
              <Text style={styles.notesTitle}>ملاحظات التوصيل أو الاستلام (اختياري)</Text>
              <TextInput
                style={styles.notesInput}
                placeholder="أضف ملاحظات للموزع أو سائق الشحن..."
                value={notes}
                onChangeText={handleNotesChange}
                multiline
                placeholderTextColor="#75786E"
              />
            </View>

            {/* Order Summary Box */}
            <View style={styles.summaryContainer}>
              <Text style={styles.summaryTitle}>ملخص الفاتورة والطلب</Text>

              <View style={styles.summaryRow}>
                <Text style={styles.summaryValue}>{subtotal.toFixed(2)} ج.م</Text>
                <Text style={styles.summaryLabel}>المجموع الفرعي</Text>
              </View>

              <View style={styles.summaryRow}>
                <Text style={styles.summaryFreeValue}>مجاني</Text>
                <Text style={styles.summaryLabel}>الشحن والتوصيل</Text>
              </View>

              <View style={styles.divider} />

              <View style={styles.totalRow}>
                <Text style={styles.totalValue}>{subtotal.toFixed(2)} ج.م</Text>
                <Text style={styles.totalLabel}>الإجمالي الكلي</Text>
              </View>

              {/* CTA Checkout Button */}
              <TouchableOpacity
                style={styles.checkoutBtn}
                onPress={handleCheckout}
                disabled={submitting}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <View style={styles.checkoutBtnContent}>
                    <MaterialIcons name="arrow-back" size={20} color="#FFFFFF" />
                    <Text style={styles.checkoutBtnText}>المتابعة لإتمام الشراء</Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>

      {/* Sticky Bottom Footer Navigation */}
      <MobileFooterNav cartCount={totalItemsCount} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF8F1',
  },
  topAppBar: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    backgroundColor: '#FFF8F1',
    borderBottomWidth: 1,
    borderBottomColor: '#EAE1D5',
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2D3C1F',
  },
  scrollContent: {
    flex: 1,
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginTop: 10,
    marginBottom: 20,
  },
  limitsBanner: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    backgroundColor: '#FFF4E5',
    padding: 12,
    marginHorizontal: 20,
    borderRadius: 8,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FFE0B2',
  },
  limitsTextContainer: {
    marginRight: 8,
  },
  limitsText: {
    fontSize: 12,
    color: '#856015',
    fontWeight: '600',
    textAlign: 'right',
  },
  backButton: {
    padding: 4,
  },
  pageTitle: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  countBadge: {
    backgroundColor: '#F6EDE0',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#45483F',
  },
  cartList: {
    gap: 12,
    marginBottom: 16,
  },
  cartCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EAE1D5',
    elevation: 2,
    shadowColor: '#2D3C1F',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
  },
  cardLeftCol: {
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    height: 90,
  },
  cardPrice: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  stepperAndTrashRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  trashBtn: {
    padding: 4,
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F6EDE0',
    borderRadius: 20,
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 10,
  },
  stepperBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperNumber: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  cardRightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    justifyContent: 'flex-end',
  },
  itemInfo: {
    alignItems: 'flex-end',
    flexShrink: 1,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#1F1B13',
    textAlign: 'right',
  },
  itemVariant: {
    fontSize: 12,
    color: '#75786E',
    marginTop: 2,
    textAlign: 'right',
  },
  offerBadge: {
    backgroundColor: '#FFE2E0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    marginTop: 3,
    alignSelf: 'flex-end',
  },
  offerBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#BA1A1A',
  },
  itemImage: {
    width: 84,
    height: 84,
    borderRadius: 16,
  },
  notesSection: {
    marginBottom: 16,
  },
  notesTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#1F1B13',
    marginBottom: 6,
    textAlign: 'right',
  },
  notesInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EAE1D5',
    borderRadius: 16,
    padding: 12,
    fontSize: 12,
    color: '#1F1B13',
    textAlign: 'right',
    height: 60,
  },
  summaryContainer: {
    backgroundColor: '#F6EDE0',
    borderRadius: 24,
    padding: 20,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#EAE1D5',
  },
  summaryTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1F1B13',
    textAlign: 'right',
    marginBottom: 16,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  summaryLabel: {
    fontSize: 14,
    color: '#45483F',
  },
  summaryValue: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  summaryFreeValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#2D3C1F',
  },
  divider: {
    height: 1,
    backgroundColor: '#EAE1D5',
    marginVertical: 12,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  totalLabel: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  totalValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1F1B13',
  },
  checkoutBtn: {
    backgroundColor: '#2D3C1F',
    borderRadius: 9999,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkoutBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkoutBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  securityCaption: {
    textAlign: 'center',
    fontSize: 11,
    color: '#75786E',
    marginTop: 12,
  },
  centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
    color: '#75786E',
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1F1B13',
    marginTop: 10,
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 13,
    color: '#75786E',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 20,
    maxWidth: 260,
  },
  successTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2D3C1F',
    marginTop: 10,
    marginBottom: 6,
  },
  successSub: {
    fontSize: 13,
    color: '#45483F',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 20,
    maxWidth: 280,
  },
  homeBtn: {
    backgroundColor: '#2D3C1F',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 20,
  },
  homeBtnText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
});
