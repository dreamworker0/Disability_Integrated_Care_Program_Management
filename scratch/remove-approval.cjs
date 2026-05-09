const fs = require('fs');
const file = 'src/components/admin/Settings.tsx';
let content = fs.readFileSync(file, 'utf8');
content = content.replace(/\{\/\*\s*결재 라인 설정\s*\*\/\}.*?(?=<HolidayManager)/s, '');
fs.writeFileSync(file, content, 'utf8');
console.log('done');
