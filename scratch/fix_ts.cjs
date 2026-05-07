const fs = require('fs');
const path = 'd:/app/Disability_Weekly_Activity_Record_Management/src/components/admin/MonthlyActivityReport.tsx';
let content = fs.readFileSync(path, 'utf8');

// 1. VoucherPayment import 추가
if (!content.includes('import type { VoucherPayment }')) {
  content = content.replace(
    "import type { Organization } from '../../types/organization';",
    "import type { Organization } from '../../types/organization';\nimport type { VoucherPayment } from '../../types/voucherPayment';"
  );
}

// 2. vouchers useState 타입 변경
content = content.replace(
  "const [vouchers, setVouchers] = useState<Record<string, unknown>[]>([]);",
  "const [vouchers, setVouchers] = useState<VoucherPayment[]>([]);"
);

// 3. getDocs 이후 vouchers 데이터 할당시 as unknown as VoucherPayment[] 처리
content = content.replace(
  "setVouchers(vSnap.docs.map(d => ({ id: d.id, ...d.data() })));",
  "setVouchers(vSnap.docs.map(d => ({ id: d.id, ...d.data() } as unknown as VoucherPayment)));"
);

// 4. html2pdf 이미지 타입 에러 캐스팅 (as 'jpeg')
content = content.replace(
  "image:        { type: 'jpeg', quality: 1 },",
  "image:        { type: 'jpeg' as const, quality: 1 },"
);

// 5. voucher 파싱 오류 해결 (v.approvedAt, v.beneficiaryName 캐스팅)
const parsingTarget = `const dateKey = isDate ? startDateStr : (v.approvedAt ? v.approvedAt.substring(0, 10).replace(/[\\\\/.]/g, '-') : '');
      const bName = (v.beneficiaryName || '').trim();`;
const parsingReplacement = `const dateKey = isDate ? startDateStr : (v.approvedAt ? String(v.approvedAt).substring(0, 10).replace(/[\\\\/.]/g, '-') : '');
      const bName = String(v.beneficiaryName || '').trim();`;
content = content.replace(parsingTarget, parsingReplacement);

const baseHoursTarget = `const baseHours = Math.abs(v.usedHours || 0);`;
const baseHoursReplacement = `const baseHours = Math.abs(Number(v.usedHours) || 0);`;
content = content.replace(baseHoursTarget, baseHoursReplacement);

fs.writeFileSync(path, content, 'utf8');
console.log('Success');
