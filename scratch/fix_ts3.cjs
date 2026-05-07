const fs = require('fs');

// 1. ActivityRecordModal.tsx 수정
const modalPath = 'd:/app/Disability_Weekly_Activity_Record_Management/src/components/admin/ActivityRecordModal.tsx';
let modalContent = fs.readFileSync(modalPath, 'utf8');

modalContent = modalContent.replace(
  "const anyVp = vp as Record<string, unknown>;",
  "const anyVp = vp as any;"
);

fs.writeFileSync(modalPath, modalContent, 'utf8');


// 2. MonthlyActivityReport.tsx 수정
const reportPath = 'd:/app/Disability_Weekly_Activity_Record_Management/src/components/admin/MonthlyActivityReport.tsx';
let reportContent = fs.readFileSync(reportPath, 'utf8');

reportContent = reportContent.replace(
  "setOrganization(orgData);",
  "setOrganization(orgData as any);"
);

fs.writeFileSync(reportPath, reportContent, 'utf8');

console.log('Success');
