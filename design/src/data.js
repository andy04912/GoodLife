export const depts = [
  { id: 'sales', name: '業務部', lv: 5, seat: '12／16 人', effect: '每小時多賺 1,240', cost: '8,400', floor: 2 },
  { id: 'rd', name: '研發部', lv: 4, seat: '6／8 人', effect: '獲利 +60%', cost: '12,800', floor: 1 },
  { id: 'mkt', name: '行銷部', lv: 3, seat: '4／4 人', effect: '市場評價 +18%', cost: '7,450', floor: 0 },
  { id: 'fin', name: '財務部', lv: 2, seat: '2／4 人', effect: '離線多累積 2 小時', cost: '5,200', floor: 3 },
  { id: 'hr', name: '人資部', lv: 1, seat: '2／4 人', effect: '招募費用 −5%', cost: '3,000', floor: 3 },
];
export const ICON = {
  sales: 'M4 19h16M6 15l4-5 4 3 5-8M19 9V5h-4', rd: 'M9.500 3.500h5M10.500 3.500v6L5.500 18c-.6 1.200.200 2.500 1.500 2.500h10c1.300 0 2.100-1.300 1.500-2.500l-5-8.500v-6M8 15h8',
  mkt: 'M4 10v4h3l8 4.500v-13L7 10zM18 9.500a3.500 3.500 0 0 1 0 5M8 14.500l1.500 5', fin: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM14.800 9c-.5-1-1.500-1.500-2.800-1.500-1.600 0-2.800.8-2.800 2.200 0 3 5.800 1.500 5.800 4.500 0 1.500-1.300 2.300-3 2.300-1.500 0-2.600-.6-3.100-1.700M12 6v12',
  hr: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.500 19c0-3 2.300-5 5.500-5s5.500 2 5.500 5M16 5.500a3 3 0 0 1 0 5.500M17.500 14.300c1.900.7 3 2.400 3 4.700',
};
export const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[k]}"/></svg>`;
export const spark = (w, h) => { let y = 0.7, d = ''; const k = [.7,.66,.71,.62,.64,.55,.58,.5,.53,.45,.5,.42,.36,.4,.33,.36,.27,.3,.22,.25,.17,.2,.12]; k.forEach((v, i) => { d += `${i ? 'L' : 'M'}${((i / (k.length - 1)) * w).toFixed(1)} ${(v * h).toFixed(1)}`; }); return d; };
