import React from 'react';
import { View } from 'react-native';
import { Card } from './Card';

export function SkeletonCard() {
  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ gap: 8, flex: 1 }}>
          <View style={{ width: '48%', height: 18, borderRadius: 8, backgroundColor: '#EDF1E9' }} />
          <View style={{ width: '75%', height: 12, borderRadius: 6, backgroundColor: '#F2F5EF' }} />
        </View>
        <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: '#EDF1E9' }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ width: 110, height: 30, borderRadius: 15, backgroundColor: '#EDF1E9' }} />
        <View style={{ width: 130, height: 30, borderRadius: 15, backgroundColor: '#F2F5EF' }} />
      </View>
    </Card>
  );
}
