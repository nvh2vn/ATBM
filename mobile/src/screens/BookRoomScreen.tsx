import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation';
import type { Booking, Room } from '../types';
import { get, post } from '../api';
import { Button, Card, Chip, Empty, Field, H, Row, Screen, Stepper, T, useAction } from '../ui';
import { dowLabel, isoDateVn, money, vnToIso } from '../format';
import { colors } from '../theme';

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function BookRoomScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'BookRoom'>) {
  const forGuest = !!route.params?.forGuest;
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const iso = isoDateVn(i);
        const [y, mo, d] = iso.split('-').map(Number);
        return { y, mo, d, label: `${dowLabel(new Date(`${iso}T00:00:00Z`).getUTCDay())} ${d}/${mo}` };
      }),
    [],
  );
  const [dayIdx, setDayIdx] = useState(0);
  const [startMin, setStartMin] = useState(() => {
    const now = new Date(Date.now() + 7 * 3600000 + 45 * 60000);
    return Math.min(1380, Math.ceil((now.getUTCHours() * 60 + now.getUTCMinutes()) / 30) * 30);
  });
  const [duration, setDuration] = useState(120);
  const [guests, setGuests] = useState(2);
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [picked, setPicked] = useState<Room | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const { busy, run } = useAction();

  const range = () => {
    const day = days[dayIdx];
    const start = vnToIso(day.y, day.mo, day.d, Math.floor(startMin / 60), startMin % 60);
    const end = new Date(Date.parse(start) + duration * 60000).toISOString();
    return { start, end };
  };

  const search = () =>
    run(async () => {
      const { start, end } = range();
      const r = await get<{ rooms: Room[] }>(`/rooms/availability?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&guests=${guests}`);
      setRooms(r.rooms);
      setPicked(null);
    });

  const book = () =>
    run(async () => {
      if (!picked) {
        return;
      }
      const { start, end } = range();
      const r = await post<{ booking: Booking }>('/bookings', {
        room_id: picked.id,
        start_at: start,
        end_at: end,
        guests,
        ...(forGuest ? { guest_name: guestName.trim(), ...(guestPhone.trim() ? { guest_phone: guestPhone.trim() } : {}) } : {}),
      });
      navigation.replace('BookingDetail', { id: r.booking.id });
    });

  return (
    <Screen>
      <H>{forGuest ? 'Đặt phòng hộ khách' : 'Chọn thời gian'}</H>
      <Card>
        <T muted>Ngày</T>
        <Row style={{ flexWrap: 'wrap', marginTop: 8 }}>
          {days.map((d, i) => (
            <Chip key={d.label} label={d.label} active={i === dayIdx} onPress={() => { setDayIdx(i); setRooms(null); }} />
          ))}
        </Row>
        <Stepper label="Giờ bắt đầu" value={startMin} min={0} max={1410} step={30} format={hhmm} onChange={v => { setStartMin(v); setRooms(null); }} />
        <Stepper label="Thời lượng" value={duration} min={60} max={480} step={30} format={m => `${m / 60} giờ`} onChange={v => { setDuration(v); setRooms(null); }} />
        <Stepper label="Số người" value={guests} min={1} max={30} onChange={v => { setGuests(v); setRooms(null); }} />
        {forGuest ? (
          <View style={{ marginTop: 8 }}>
            <Field label="Tên khách" value={guestName} onChangeText={setGuestName} autoCapitalize="words" />
            <Field label="Số điện thoại (không bắt buộc)" value={guestPhone} onChangeText={setGuestPhone} keyboardType="phone-pad" />
          </View>
        ) : null}
        <Button title="Tìm phòng trống" onPress={search} loading={busy && !picked} />
      </Card>

      {rooms ? (
        <>
          <H>Phòng phù hợp</H>
          {rooms.length === 0 ? <Empty text="Không có phòng đủ chỗ" /> : null}
          {rooms.map(r => {
            const active = picked?.id === r.id;
            return (
              <Card
                key={r.id}
                onPress={r.available ? () => setPicked(r) : undefined}
                style={{ opacity: r.available ? 1 : 0.5, borderColor: active ? colors.primary : colors.border, borderWidth: active ? 2 : 1 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View>
                    <T bold size={16}>{r.code} · {r.room_type}</T>
                    <T muted>Tối đa {r.capacity} người · {money(r.price_per_hour)}/giờ</T>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <T bold color={colors.primary}>{money(r.price_estimate)}</T>
                    <T muted size={12}>{r.available ? 'Còn trống' : 'Đã kín'}</T>
                  </View>
                </Row>
              </Card>
            );
          })}
          {picked ? (
            <Button
              title={`Đặt phòng ${picked.code} (cọc 30%)`}
              loading={busy}
              disabled={forGuest && !guestName.trim()}
              onPress={book}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
