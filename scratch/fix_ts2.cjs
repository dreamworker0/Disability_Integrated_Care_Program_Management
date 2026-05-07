const fs = require('fs');
const path = 'd:/app/Disability_Weekly_Activity_Record_Management/src/components/admin/MonthlyActivityReport.tsx';
let content = fs.readFileSync(path, 'utf8');

// 1. jsPDF orientation 캐스팅 추가
content = content.replace(
  "jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }",
  "jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' as const }"
);

// 2. v.usedHours 를 v.totalMinutes / 60 으로 변경
content = content.replace(
  "const baseHours = Math.abs(Number((v as any).usedHours) || 0);", // 이전 스크립트가 잘못 들어갔을 가능성 고려, 정규식 사용
  "const baseHours = Math.abs((v.totalMinutes || 0) / 60);"
);
// 만약 이전 스크립트 결과로 `v.usedHours` 가 그대로 남아있을 경우 대비:
content = content.replace(
  /const baseHours = Math\.abs\(Number\(v\.usedHours\) \|\| 0\);/g,
  "const baseHours = Math.abs((v.totalMinutes || 0) / 60);"
);

fs.writeFileSync(path, content, 'utf8');
console.log('Success');
