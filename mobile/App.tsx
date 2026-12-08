import React from 'react';
import { ActivityIndicator, StatusBar, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { AuthProvider, useAuth } from './src/AuthContext';
import type { RootStackParamList } from './src/navigation';
import { colors } from './src/theme';
import { LoginScreen, RegisterScreen } from './src/screens/AuthScreens';
import { BookRoomScreen } from './src/screens/BookRoomScreen';
import { BookingDetailScreen, BookingsScreen, PaymentsScreen } from './src/screens/BookingScreens';
import { RoomBoardScreen, ShiftScreen, StayDetailScreen, WalkInScreen } from './src/screens/StaffScreens';
import { AdminScreen, DashboardScreen } from './src/screens/ManagerScreens';
import { ProfileScreen } from './src/screens/ProfileScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator();

const icon = (emoji: string) => () => <Text style={{ fontSize: 18 }}>{emoji}</Text>;
const tabOpts = { headerStyle: { backgroundColor: colors.primary }, headerTintColor: '#fff', tabBarActiveTintColor: colors.primary };

function CustomerTabs() {
  return (
    <Tab.Navigator screenOptions={tabOpts}>
      <Tab.Screen name="MyBookings" component={BookingsScreen} options={{ title: 'Đơn của tôi', tabBarIcon: icon('📅') }} />
      <Tab.Screen name="Payments" component={PaymentsScreen} options={{ title: 'Giao dịch', tabBarIcon: icon('💳') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Tài khoản', tabBarIcon: icon('👤') }} />
    </Tab.Navigator>
  );
}

function StaffTabs() {
  return (
    <Tab.Navigator screenOptions={tabOpts}>
      <Tab.Screen name="Board" component={RoomBoardScreen} options={{ title: 'Phòng', tabBarIcon: icon('🎤') }} />
      <Tab.Screen name="Bookings" component={BookingsScreen} options={{ title: 'Đơn đặt', tabBarIcon: icon('📅') }} />
      <Tab.Screen name="Shift" component={ShiftScreen} options={{ title: 'Ca làm', tabBarIcon: icon('⏱') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Tài khoản', tabBarIcon: icon('👤') }} />
    </Tab.Navigator>
  );
}

function ManagerTabs() {
  return (
    <Tab.Navigator screenOptions={tabOpts}>
      <Tab.Screen name="Dashboard" component={DashboardScreen} options={{ title: 'Tổng quan', tabBarIcon: icon('📊') }} />
      <Tab.Screen name="Board" component={RoomBoardScreen} options={{ title: 'Phòng', tabBarIcon: icon('🎤') }} />
      <Tab.Screen name="Bookings" component={BookingsScreen} options={{ title: 'Đơn đặt', tabBarIcon: icon('📅') }} />
      <Tab.Screen name="Admin" component={AdminScreen} options={{ title: 'Quản trị', tabBarIcon: icon('⚙️') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Tài khoản', tabBarIcon: icon('👤') }} />
    </Tab.Navigator>
  );
}

function Root() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }
  const header = { headerStyle: { backgroundColor: colors.primary }, headerTintColor: '#fff' };
  return (
    <Stack.Navigator screenOptions={header}>
      {!user ? (
        <>
          <Stack.Screen name="Login" component={LoginScreen} options={{ title: 'Đăng nhập', headerShown: false }} />
          <Stack.Screen name="Register" component={RegisterScreen} options={{ title: 'Đăng ký' }} />
        </>
      ) : (
        <>
          <Stack.Screen
            name="Tabs"
            component={user.role === 'manager' ? ManagerTabs : user.role === 'staff' ? StaffTabs : CustomerTabs}
            options={{ headerShown: false }}
          />
          <Stack.Screen name="BookRoom" component={BookRoomScreen} options={{ title: 'Đặt phòng' }} />
          <Stack.Screen name="BookingDetail" component={BookingDetailScreen} options={{ title: 'Chi tiết đơn' }} />
          <Stack.Screen name="StayDetail" component={StayDetailScreen} options={{ title: 'Phiên hát' }} />
          <Stack.Screen name="WalkIn" component={WalkInScreen} options={{ title: 'Khách vãng lai' }} />
        </>
      )}
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <AuthProvider>
        <NavigationContainer>
          <Root />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
