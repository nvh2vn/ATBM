import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation';
import type { Room, Shift, Stay } from '../types';
import { patch, post } from '../api';
import { useAuth } from '../AuthContext';
import { Badge, Button, Card, Empty, ErrorBox, Field, H, KV, Row, Screen, Stepper, T, confirm, useAction, useGet } from '../ui';
import { ROOM_STATUS, fmtDateTime, fmtTime, money } from '../format';
import { colors, statusColor } from '../theme';

export function RoomBoardScreen() {
  const nav = useNavigation<any>();
  const { user } = useAuth();
  const { busy, run } = useAction();
  const { data, loading, error, reload } = useGet<{ rooms: Room[] }>('/rooms/board');

  const setStatus = (r: Room, status: 'available' | 'maintenance' | 'cleaning') =>
    run(async () => {
      await patch(`/rooms/${r.id}/status`, { status });
      await reload();
    });

  const onPress = (r: Room) => {
    if (r.status === 'occupied' && r.stay_id) {
      nav.navigate('StayDetail', { id: r.stay_id });
    } else if (r.status === 'available') {
      Alert.alert(`Phòng ${r.code}`, 'Bạn muốn làm gì?', [
        { text: 'Mở phòng cho khách vãng lai', onPress: () => nav.navigate('WalkIn', { room: { id: r.id, code: r.code, capacity: r.capacity } }) },
        ...(user?.role === 'manager' ? [{ text: 'Chuyển sang bảo trì', onPress: () => setStatus(r, 'maintenance') }] : []),
        { text: 'Đóng', style: 'cancel' as const },
      ]);
    } else if (r.status === 'cleaning') {
      confirm(`Phòng ${r.code}`, 'Đã dọn xong, đặt phòng về trạng thái trống?', () => setStatus(r, 'available'));
    } else if (r.status === 'maintenance') {
      confirm(`Phòng ${r.code}`, 'Bảo trì xong, đưa phòng vào hoạt động lại?', () => setStatus(r, 'available'));
    }
  };

  const counts = (data?.rooms ?? []).reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
  return (
    <Screen onRefresh={reload} refreshing={loading || busy}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      <Row style={{ flexWrap: 'wrap', marginBottom: 8 }}>
        {Object.keys(ROOM_STATUS).map(k => (
          <View key={k} style={{ marginRight: 8, marginBottom: 6 }}>
            <Badge text={`${ROOM_STATUS[k]}: ${counts[k] ?? 0}`} status={k} />
          </View>
        ))}
      </Row>
      <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {data?.rooms.map(r => (
          <Card key={r.id} onPress={() => onPress(r)} style={{ width: '48.5%', borderColor: statusColor[r.status], borderWidth: 2 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T bold size={20}>{r.code}</T>
              <Badge text={ROOM_STATUS[r.status]} status={r.status} />
            </Row>
            <T muted>{r.room_type} · {r.capacity} người</T>
            {r.status === 'occupied' ? (
              <>
                <T size={13}>{r.customer_name ?? r.guest_name ?? 'Khách'}</T>
                <T muted size={12}>Vào {fmtTime(r.checkin_at)} · đến {fmtTime(r.end_at)}</T>
              </>
            ) : null}
          </Card>
        ))}
      </Row>
    </Screen>
  );
}

export function WalkInScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'WalkIn'>) {
  const { room } = route.params;
  const { busy, run } = useAction();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [guests, setGuests] = useState(2);
  const [minutes, setMinutes] = useState(60);
  return (
    <Screen>
      <H>Mở phòng {room.code}</H>
      <Card>
        <Field label="Tên khách" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Số điện thoại (không bắt buộc)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Stepper label="Số người" value={guests} min={1} max={room.capacity} onChange={setGuests} />
        <Stepper label="Dự kiến hát" value={minutes} min={60} max={480} step={30} format={m => `${m / 60} giờ`} onChange={setMinutes} />
        <Button
          title="Bắt đầu tính giờ"
          loading={busy}
          disabled={!name.trim()}
          onPress={() =>
            run(async () => {
              const r = await post<{ stay: Stay }>('/stays/walk-in', {
                room_id: room.id,
                planned_minutes: minutes,
                guest_name: name.trim(),
                guests,
                ...(phone.trim() ? { guest_phone: phone.trim() } : {}),
              });
              navigation.replace('StayDetail', { id: r.stay.id });
            })
          }
        />
      </Card>
    </Screen>
  );
}

export function StayDetailScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'StayDetail'>) {
  const { busy, run } = useAction();
  const { data, error, reload } = useGet<{ stay: Stay }>(`/stays/${route.params.id}`);
  const [showRooms, setShowRooms] = useState(false);
  const boardQ = useGet<{ rooms: Room[] }>(showRooms ? '/rooms/board' : null);
  const s = data?.stay;

  const act = (path: string, body?: unknown) =>
    run(async () => {
      await post(`/stays/${route.params.id}/${path}`, body);
      await reload();
    });

  if (error) {
    return <Screen><ErrorBox message={error} onRetry={reload} /></Screen>;
  }
  if (!s) {
    return <Screen><Empty text="Đang tải…" /></Screen>;
  }
  const done = s.status === 'completed';
  return (
    <Screen onRefresh={reload}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T bold size={22}>Phòng {s.room_code}</T>
          <Badge text={done ? (s.paid ? 'Đã thanh toán' : 'Chờ thanh toán') : 'Đang hát'} color={done ? (s.paid ? colors.success : colors.warning) : colors.accent} />
        </Row>
        <T muted>{s.room_type} · {money(s.price_per_hour)}/giờ</T>
        <View style={{ height: 8 }} />
        <KV k="Khách" v={s.customer_name ?? '—'} />
        <KV k="Số người" v={String(s.guests)} />
        <KV k="Vào lúc" v={fmtDateTime(s.checkin_at)} />
        <KV k="Dự kiến đến" v={fmtDateTime(s.end_at)} />
        {done ? <KV k="Ra lúc" v={fmtDateTime(s.checkout_at)} /> : null}
      </Card>

      {done ? (
        <Card>
          <KV k="Tổng tiền giờ hát" v={money(s.total_amount)} bold />
          <KV k="Đã đặt cọc" v={money(s.deposit_paid)} />
          {s.amount_due ? <KV k="Khách cần trả" v={money(s.amount_due)} bold /> : null}
          {s.refund_due ? <KV k="Hoàn lại cho khách" v={money(s.refund_due)} bold /> : null}
        </Card>
      ) : null}

      {!done ? (
        <>
          <H>Thao tác</H>
          <Row>
            <Button style={{ flex: 1, marginRight: 6 }} variant="secondary" title="+30 phút" loading={busy} onPress={() => act('extend', { minutes: 30 })} />
            <Button style={{ flex: 1, marginLeft: 6 }} variant="secondary" title="+1 giờ" loading={busy} onPress={() => act('extend', { minutes: 60 })} />
          </Row>
          <Button title="Đổi phòng" variant="secondary" onPress={() => setShowRooms(v => !v)} />
          {showRooms ? (
            <Card>
              <T muted>Chọn phòng trống để chuyển sang:</T>
              {boardQ.data?.rooms.filter(r => r.status === 'available' && r.capacity >= s.guests).map(r => (
                <Button
                  key={r.id}
                  title={`${r.code} · ${r.room_type}`}
                  variant="ghost"
                  onPress={() =>
                    confirm('Đổi phòng?', `Chuyển sang phòng ${r.code}. Tiền tính theo đơn giá phòng mới.`, async () => {
                      const ok = await run(() => post(`/stays/${route.params.id}/change-room`, { room_id: r.id }));
                      if (ok) {
                        setShowRooms(false);
                        reload();
                      }
                    })
                  }
                />
              ))}
              {boardQ.data && boardQ.data.rooms.filter(r => r.status === 'available' && r.capacity >= s.guests).length === 0 ? <T muted>Không có phòng trống phù hợp</T> : null}
            </Card>
          ) : null}
          <Button
            title="Check-out & tính tiền"
            variant="danger"
            loading={busy}
            onPress={() => confirm('Check-out?', 'Kết thúc phiên hát và tính tiền theo thời gian thực tế (tối thiểu 1 giờ).', () => act('check-out'))}
          />
        </>
      ) : null}

      {done && !s.paid ? (
        <>
          <H>Thu tiền</H>
          <Button title="Đã nhận tiền mặt" loading={busy} onPress={() => act('pay', { method: 'cash' })} />
          <Button title="Đã nhận chuyển khoản" variant="secondary" loading={busy} onPress={() => act('pay', { method: 'transfer' })} />
        </>
      ) : null}
      {done && s.paid ? <Button title="Về sơ đồ phòng" variant="secondary" onPress={() => navigation.popToTop()} /> : null}
    </Screen>
  );
}

export function ShiftScreen() {
  const { busy, run } = useAction();
  const { data, loading, error, reload } = useGet<{ shifts: Shift[] }>('/shifts');
  const [cash, setCash] = useState('');
  const open = data?.shifts.find(s => s.status === 'open');
  const [summary, setSummary] = useState<{ collected_total: number; transactions: number; cash_counted: number | null } | null>(null);

  return (
    <Screen onRefresh={reload} refreshing={loading}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      <Card>
        {open ? (
          <>
            <T bold size={16} color={colors.success}>Đang trong ca</T>
            <T muted>Mở lúc {fmtDateTime(open.opened_at)}</T>
            <View style={{ height: 8 }} />
            <Field label="Tiền mặt kiểm đếm cuối ca (VNĐ)" value={cash} onChangeText={setCash} keyboardType="number-pad" />
            <Button
              title="Đóng ca"
              variant="danger"
              loading={busy}
              onPress={() =>
                confirm('Đóng ca?', 'Hệ thống sẽ tổng kết số tiền bạn đã thu trong ca.', () =>
                  run(async () => {
                    const r = await post<{ summary: { collected_total: number; transactions: number; cash_counted: number | null } }>('/shifts/close', {
                      ...(cash ? { cash_counted: Number(cash) } : {}),
                    });
                    setSummary(r.summary);
                    setCash('');
                    await reload();
                  }),
                )
              }
            />
          </>
        ) : (
          <>
            <T bold size={16}>Chưa mở ca</T>
            <Button
              title="Mở ca làm việc"
              loading={busy}
              onPress={() => run(async () => {
                await post('/shifts/open');
                setSummary(null);
                await reload();
              })}
            />
          </>
        )}
      </Card>
      {summary ? (
        <Card style={{ borderColor: colors.success }}>
          <H>Tổng kết ca vừa đóng</H>
          <KV k="Số giao dịch" v={String(summary.transactions)} />
          <KV k="Tổng thu (trừ hoàn)" v={money(summary.collected_total)} bold />
          {summary.cash_counted !== null ? <KV k="Tiền mặt kiểm đếm" v={money(summary.cash_counted)} /> : null}
        </Card>
      ) : null}
      <H>Lịch ca của tôi</H>
      {data?.shifts.length === 0 ? <Empty text="Chưa có ca nào" /> : null}
      {data?.shifts.map(s => (
        <Card key={s.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{fmtDateTime(s.start_at)} → {fmtTime(s.end_at)}</T>
            <Badge text={s.status === 'open' ? 'Đang mở' : s.status === 'closed' ? 'Đã đóng' : 'Đã xếp'} color={s.status === 'open' ? colors.success : s.status === 'closed' ? colors.muted : colors.info} />
          </Row>
          {s.note ? <T muted>{s.note}</T> : null}
        </Card>
      ))}
    </Screen>
  );
}
