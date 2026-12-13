import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation';
import type { Booking, Room } from '../types';
import { errorMessage, get, post } from '../api';
import { Button, Card, Field, Row, Stepper, T, useAction } from '../ui';
import { dowLabel, isoDateVn, money, vnToIso } from '../format';
import { colors } from '../theme';

// Lưới giờ: mỗi ô 30 phút, từ 08:00 đến 24:00. Giờ đặt tối thiểu 1 tiếng (2 ô).
const OPEN_H = 8;
const CLOSE_H = 24;
const SLOT_MIN = 30;
const SLOTS = ((CLOSE_H - OPEN_H) * 60) / SLOT_MIN;
const MIN_SLOTS = 2;
const CELL_W = 44;
const ROW_H = 44;
const LABEL_W = 64;
const BOOKED = colors.accent;
const LOCKED = colors.muted + '55';

interface ScheduleRoom extends Room {
  busy: { start_at: string; end_at: string }[];
}
interface Sel {
  roomId: string;
  from: number;
  to: number; // chỉ số ô cuối, tính cả ô này
}

const hhmm = (slot: number) => {
  const m = OPEN_H * 60 + slot * SLOT_MIN;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export function BookRoomScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'BookRoom'>) {
  const forGuest = !!route.params?.forGuest;
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const iso = isoDateVn(i);
        const [y, mo, d] = iso.split('-').map(Number);
        return { y, mo, d, dow: dowLabel(new Date(`${iso}T00:00:00Z`).getUTCDay()) };
      }),
    [],
  );
  const [dayIdx, setDayIdx] = useState(0);
  const [guests, setGuests] = useState(2);
  const [rooms, setRooms] = useState<ScheduleRoom[] | null>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const { busy, run } = useAction();

  const day = days[dayIdx];
  const slotStart = (slot: number) => {
    const m = OPEN_H * 60 + slot * SLOT_MIN;
    return Date.parse(vnToIso(day.y, day.mo, day.d, Math.floor(m / 60), m % 60));
  };

  // Tải lịch của ngày đang chọn
  useEffect(() => {
    let alive = true;
    setRooms(null);
    setSel(null);
    const start = new Date(slotStart(0)).toISOString();
    const end = new Date(slotStart(SLOTS)).toISOString();
    get<{ rooms: ScheduleRoom[] }>(`/rooms/schedule?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`)
      .then(r => alive && setRooms(r.rooms))
      .catch(e => alive && Alert.alert('Lỗi', errorMessage(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayIdx]);

  const now = Date.now();
  const cellState = (r: ScheduleRoom, slot: number): 'free' | 'booked' | 'locked' => {
    const s = slotStart(slot);
    const e = s + SLOT_MIN * 60000;
    if (r.status === 'maintenance' || r.capacity < guests || s < now) {
      return 'locked';
    }
    return r.busy.some(b => Date.parse(b.start_at) < e && Date.parse(b.end_at) > s) ? 'booked' : 'free';
  };

  const allFree = (r: ScheduleRoom, from: number, to: number) => {
    for (let i = from; i <= to; i++) {
      if (cellState(r, i) !== 'free') {
        return false;
      }
    }
    return true;
  };

  const tap = (r: ScheduleRoom, i: number) => {
    if (cellState(r, i) !== 'free') {
      return;
    }
    if (sel && sel.roomId === r.id) {
      if (i === sel.from) {
        setSel(null);
        return;
      }
      if (i > sel.from && allFree(r, sel.from, i)) {
        setSel({ ...sel, to: i });
        return;
      }
    }
    setSel({ roomId: r.id, from: i, to: i + 1 < SLOTS && cellState(r, i + 1) === 'free' ? i + 1 : i });
  };

  const selRoom = rooms?.find(r => r.id === sel?.roomId) ?? null;
  const slots = sel ? sel.to - sel.from + 1 : 0;
  const valid = !!sel && slots >= MIN_SLOTS;
  const minutes = slots * SLOT_MIN;
  const rangeIso = () => {
    const start = new Date(slotStart(sel!.from)).toISOString();
    const end = new Date(slotStart(sel!.to + 1)).toISOString();
    return { start, end };
  };

  // Giá ước tính do máy chủ tính cho khoảng đã chọn
  useEffect(() => {
    setPrice(null);
    if (!sel || !valid) {
      return;
    }
    let alive = true;
    const { start, end } = rangeIso();
    get<{ rooms: Room[] }>(`/rooms/availability?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&guests=${guests}`)
      .then(r => alive && setPrice(r.rooms.find(x => x.id === sel.roomId)?.price_estimate ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.roomId, sel?.from, sel?.to, guests]);

  const next = () =>
    run(async () => {
      if (!sel || !valid) {
        return;
      }
      const { start, end } = rangeIso();
      const r = await post<{ booking: Booking }>('/bookings', {
        room_id: sel.roomId,
        start_at: start,
        end_at: end,
        guests,
        ...(forGuest ? { guest_name: guestName.trim(), ...(guestPhone.trim() ? { guest_phone: guestPhone.trim() } : {}) } : {}),
      });
      navigation.replace('BookingDetail', { id: r.booking.id });
    });

  const firstFree = useMemo(() => {
    if (dayIdx !== 0) {
      return 0;
    }
    for (let i = 0; i < SLOTS; i++) {
      if (slotStart(i) + SLOT_MIN * 60000 > Date.now()) {
        return i;
      }
    }
    return 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayIdx]);

  return (
    <View style={s.root}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 12 }}>
        <View style={s.pad}>
          <Card>
            <T bold size={16}>Tháng {day.mo}, {day.y}</T>
            <Row style={{ marginTop: 10, justifyContent: 'space-between' }}>
              {days.map((d, i) => {
                const active = i === dayIdx;
                return (
                  <Pressable key={i} onPress={() => setDayIdx(i)} style={[s.day, active && s.dayActive]}>
                    <T size={11} color={active ? '#fff' : colors.muted}>{i === 0 ? 'Nay' : d.dow}</T>
                    <T bold size={13} color={active ? '#fff' : colors.text}>{d.d}/{d.mo}</T>
                  </Pressable>
                );
              })}
            </Row>
          </Card>

          <Row style={{ flexWrap: 'wrap', marginTop: 4, marginBottom: 8 }}>
            <Legend color="#fff" label="Trống" border />
            <Legend color={BOOKED} label="Đã đặt" />
            <Legend color={LOCKED} label="Khoá" />
            <Legend color={colors.primary} label="Đang chọn" />
          </Row>

          {forGuest ? (
            <Card>
              <Field label="Tên khách" value={guestName} onChangeText={setGuestName} autoCapitalize="words" />
              <Field label="Số điện thoại (không bắt buộc)" value={guestPhone} onChangeText={setGuestPhone} keyboardType="phone-pad" />
            </Card>
          ) : null}
        </View>

        {/* Lưới phòng × giờ */}
        {rooms === null ? (
          <T muted style={{ textAlign: 'center', marginVertical: 24 }}>Đang tải lịch…</T>
        ) : (
          <View style={s.gridWrap}>
            <View>
              <View style={[s.headCell, { width: LABEL_W, height: 32 }]} />
              {rooms.map(r => (
                <View key={r.id} style={[s.labelCell, { width: LABEL_W, height: ROW_H }]}>
                  <T bold size={13}>{r.code}</T>
                  <T muted size={10}>{r.capacity} người</T>
                </View>
              ))}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentOffset={{ x: Math.max(0, (firstFree - 1) * CELL_W), y: 0 }}>
              <View>
                <Row>
                  {Array.from({ length: SLOTS / 2 }, (_, h) => (
                    <View key={h} style={[s.headCell, { width: CELL_W * 2, height: 32 }]}>
                      <T size={11} muted>{hhmm(h * 2)}</T>
                    </View>
                  ))}
                </Row>
                {rooms.map(r => (
                  <Row key={r.id}>
                    {Array.from({ length: SLOTS }, (_, i) => {
                      const st = cellState(r, i);
                      const picked = sel?.roomId === r.id && i >= sel.from && i <= sel.to;
                      const bg = picked ? colors.primary : st === 'booked' ? BOOKED : st === 'locked' ? LOCKED : '#fff';
                      return (
                        <Pressable
                          key={i}
                          onPress={() => tap(r, i)}
                          style={[s.cell, { width: CELL_W, height: ROW_H, backgroundColor: bg }, i % 2 === 1 && s.cellHour]}
                        />
                      );
                    })}
                  </Row>
                ))}
              </View>
            </ScrollView>
          </View>
        )}
        <T muted size={12} style={{ marginHorizontal: 16, marginTop: 8 }}>
          Chạm ô bắt đầu rồi chạm ô kết thúc (tối thiểu 1 giờ). Ô xám là quá giờ, đang bảo trì hoặc phòng không đủ chỗ.
        </T>
      </ScrollView>

      {/* Thanh tổng kết cố định phía dưới */}
      <View style={s.bar}>
        <Stepper label="Số người" value={guests} min={1} max={30} onChange={v => { setGuests(v); setSel(null); }} />
        <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <T bold>
            {sel && selRoom ? `${selRoom.code} · ${hhmm(sel.from)}–${hhmm(sel.to + 1)}` : 'Chưa chọn giờ'}
          </T>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <T bold>Tổng giờ: {valid ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}` : '—'}</T>
          <T bold color={colors.primary}>Tổng tiền: {valid ? money(price) : '—'}</T>
        </Row>
        <Button title="TIẾP THEO" loading={busy} disabled={!valid || (forGuest && !guestName.trim())} onPress={next} />
      </View>
    </View>
  );
}

function Legend({ color, label, border }: { color: string; label: string; border?: boolean }) {
  return (
    <Row style={{ marginRight: 14, marginBottom: 4 }}>
      <View style={[s.legendBox, { backgroundColor: color }, border && { borderWidth: 1, borderColor: colors.border }]} />
      <T size={12}>{label}</T>
    </Row>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 16, paddingBottom: 0 },
  day: { alignItems: 'center', paddingVertical: 6, width: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  dayActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  legendBox: { width: 16, height: 16, borderRadius: 4, marginRight: 6 },
  gridWrap: { flexDirection: 'row', backgroundColor: colors.card, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  headCell: { justifyContent: 'center', alignItems: 'flex-start', paddingLeft: 4, backgroundColor: colors.bg, borderBottomWidth: 1, borderColor: colors.border },
  labelCell: { justifyContent: 'center', paddingLeft: 8, borderBottomWidth: 1, borderRightWidth: 1, borderColor: colors.border, backgroundColor: colors.bg },
  cell: { borderBottomWidth: 1, borderRightWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  cellHour: { borderRightWidth: 1 },
  bar: { backgroundColor: colors.card, padding: 16, borderTopWidth: 1, borderColor: colors.border },
});
