import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation';
import type { Booking, Payment, Stay } from '../types';
import { get, post } from '../api';
import { useAuth } from '../AuthContext';
import { Badge, Button, Card, Chip, Empty, ErrorBox, H, KV, Row, Screen, T, confirm, useAction, useGet } from '../ui';
import { BOOKING_STATUS, KIND_LABEL, METHOD_LABEL, fmtDateTime, fmtRange, money } from '../format';
import { colors } from '../theme';

const FILTERS: { key: string; label: string }[] = [
  { key: '', label: 'Tất cả' },
  { key: 'pending', label: 'Chờ cọc' },
  { key: 'confirmed', label: 'Đã xác nhận' },
  { key: 'checked_in', label: 'Đang hát' },
  { key: 'completed', label: 'Hoàn thành' },
  { key: 'cancelled', label: 'Đã hủy' },
];

export function BookingsScreen() {
  const nav = useNavigation<any>();
  const { user } = useAuth();
  const [status, setStatus] = useState('');
  const { data, loading, error, reload } = useGet<{ bookings: Booking[] }>(`/bookings${status ? `?status=${status}` : ''}`);
  const isStaff = user?.role !== 'customer';
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      {isStaff ? (
        <Button title="+ Đặt phòng hộ khách" variant="secondary" onPress={() => nav.navigate('BookRoom', { forGuest: true })} />
      ) : (
        <Button title="+ Đặt phòng mới" variant="secondary" onPress={() => nav.navigate('BookRoom')} />
      )}
      <Row style={{ flexWrap: 'wrap', marginTop: 8 }}>
        {FILTERS.map(f => (
          <Chip key={f.key} label={f.label} active={status === f.key} onPress={() => setStatus(f.key)} />
        ))}
      </Row>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data && data.bookings.length === 0 ? <Empty text="Chưa có đơn đặt phòng" /> : null}
      {data?.bookings.map(b => (
        <Card key={b.id} onPress={() => nav.navigate('BookingDetail', { id: b.id })}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold size={16}>{b.room_code} · {b.room_type}</T>
            <Badge text={BOOKING_STATUS[b.status]} status={b.status} />
          </Row>
          <T muted>{fmtRange(b.start_at, b.end_at)}</T>
          {isStaff ? <T muted>Khách: {b.customer_name ?? b.guest_name ?? '—'}</T> : null}
          <T bold color={colors.primary}>{money(b.total_estimate)}</T>
        </Card>
      ))}
    </Screen>
  );
}

export function BookingDetailScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'BookingDetail'>) {
  const { user } = useAuth();
  const { busy, run } = useAction();
  const { data, error, reload } = useGet<{ booking: Booking; payments: Payment[] }>(`/bookings/${route.params.id}`);
  const isStaff = user?.role !== 'customer';
  const isManager = user?.role === 'manager';
  const b = data?.booking;

  const payDeposit = (method: 'sandbox' | 'cash' | 'transfer') =>
    run(async () => {
      await post(`/bookings/${route.params.id}/pay-deposit`, { method });
      await reload();
    }, 'Đã ghi nhận tiền cọc, đơn được xác nhận.');

  const cancel = (force = false) =>
    run(async () => {
      const r = await post<{ refunded: number }>(`/bookings/${route.params.id}/cancel`, { force_refund: force });
      await reload();
      Alert.alert('Đã hủy đơn', r.refunded > 0 ? `Hoàn cọc ${money(r.refunded)}` : 'Không hoàn cọc (hủy sát giờ).');
    });

  const checkIn = () =>
    run(async () => {
      const r = await post<{ stay: Stay }>(`/stays/check-in/${route.params.id}`);
      navigation.replace('StayDetail', { id: r.stay.id });
    });

  const viewStay = () =>
    run(async () => {
      const { stays } = await get<{ stays: { id: string; booking_id: string }[] }>('/stays?status=active');
      const s = stays.find(x => x.booking_id === route.params.id);
      if (s) {
        navigation.replace('StayDetail', { id: s.id });
      }
    });

  if (error) {
    return <Screen><ErrorBox message={error} onRetry={reload} /></Screen>;
  }
  if (!b) {
    return <Screen><Empty text="Đang tải…" /></Screen>;
  }
  return (
    <Screen onRefresh={reload}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T bold size={20}>Phòng {b.room_code}</T>
          <Badge text={BOOKING_STATUS[b.status]} status={b.status} />
        </Row>
        <T muted>{b.room_type}</T>
        <View style={{ height: 8 }} />
        <KV k="Thời gian" v={fmtRange(b.start_at, b.end_at)} />
        <KV k="Số người" v={String(b.guests)} />
        <KV k="Khách" v={b.customer_name ?? b.guest_name ?? '—'} />
        {isStaff ? <KV k="Liên hệ" v={b.customer_phone ?? b.guest_phone ?? '—'} /> : null}
        <KV k="Tạm tính" v={money(b.total_estimate)} bold />
        <KV k="Tiền cọc (30%)" v={money(b.deposit)} bold />
      </Card>

      {data.payments.length ? (
        <>
          <H>Giao dịch</H>
          {data.payments.map(p => (
            <Card key={p.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T bold>{KIND_LABEL[p.kind]}</T>
                <T bold color={p.kind === 'refund' ? colors.danger : colors.success}>
                  {p.kind === 'refund' ? '−' : '+'}{money(p.amount)}
                </T>
              </Row>
              <T muted size={12}>{METHOD_LABEL[p.method]} · {p.ref} · {fmtDateTime(p.created_at)}</T>
            </Card>
          ))}
        </>
      ) : null}

      {b.status === 'pending' ? (
        <>
          <T muted style={{ marginBottom: 6 }}>Đơn được giữ chỗ 15 phút, cần đặt cọc để xác nhận.</T>
          {isStaff ? (
            <>
              <Button title={`Thu cọc tiền mặt ${money(b.deposit)}`} loading={busy} onPress={() => payDeposit('cash')} />
              <Button title="Thu cọc chuyển khoản" variant="secondary" loading={busy} onPress={() => payDeposit('transfer')} />
            </>
          ) : (
            <Button title={`Thanh toán cọc ${money(b.deposit)} (cổng thử nghiệm)`} loading={busy} onPress={() => payDeposit('sandbox')} />
          )}
        </>
      ) : null}

      {b.status === 'confirmed' && isStaff ? <Button title="Check-in (mở phòng)" loading={busy} onPress={checkIn} /> : null}
      {b.status === 'checked_in' && isStaff ? <Button title="Xem phiên đang hát" loading={busy} onPress={viewStay} /> : null}

      {(b.status === 'pending' || b.status === 'confirmed') ? (
        <>
          <Button
            title="Hủy đơn"
            variant="danger"
            loading={busy}
            onPress={() =>
              confirm('Hủy đơn?', 'Hủy trước giờ bắt đầu từ 2 giờ trở lên sẽ được hoàn cọc; hủy sát giờ sẽ mất cọc.', () => cancel(false), true)
            }
          />
          {isManager && b.status === 'confirmed' ? (
            <Button title="Hủy & hoàn cọc (ngoại lệ)" variant="ghost" onPress={() => confirm('Hoàn cọc ngoại lệ?', 'Chỉ quản lý được ép hoàn cọc.', () => cancel(true), true)} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

export function PaymentsScreen() {
  const { data, loading, error, reload } = useGet<{ payments: Payment[] }>('/payments');
  return (
    <Screen onRefresh={reload} refreshing={loading}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data && data.payments.length === 0 ? <Empty text="Chưa có giao dịch" /> : null}
      {data?.payments.map(p => (
        <Card key={p.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{KIND_LABEL[p.kind]}</T>
            <T bold color={p.kind === 'refund' ? colors.danger : colors.success}>
              {p.kind === 'refund' ? '−' : '+'}{money(p.amount)}
            </T>
          </Row>
          <T muted size={12}>{METHOD_LABEL[p.method]} · {p.ref}</T>
          <T muted size={12}>{fmtDateTime(p.created_at)}</T>
        </Card>
      ))}
    </Screen>
  );
}
