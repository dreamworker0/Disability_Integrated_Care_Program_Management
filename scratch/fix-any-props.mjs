import fs from 'fs';
import path from 'path';

const filesToWrap = [
  "ActivityPlanManager.tsx",
  "ActivityRecordManager.tsx",
  "AdminDashboard.tsx",
  "BeneficiaryManager.tsx",
  "ClassMatchingManager.tsx",
  "EmployeeManager.tsx",
  "ProgramManager.tsx",
  "Settings.tsx",
  "HolidayManager.tsx",
  "LogManager.tsx",
  "MonthlyActivityReport.tsx",
  "VoucherVerificationTab.tsx",
  "ActivityPlanDirectInputModal.tsx",
  "ActivityRecordModal.tsx",
  "BeneficiaryBulkInputModal.tsx",
  "DailyPlanTemplateModal.tsx",
  "ProgramBulkInputModal.tsx"
];

const srcDir = path.join('d:', 'app', 'Disability_Weekly_Activity_Record_Management', 'src', 'components', 'admin');

function getFiles(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(function(file) {
      file = path.join(dir, file);
      const stat = fs.statSync(file);
      if (stat && stat.isDirectory()) { 
          results = results.concat(getFiles(file));
      } else { 
          results.push(file);
      }
  });
  return results;
}

const files = getFiles(srcDir).filter(f => filesToWrap.includes(path.basename(f)));

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  if (content.includes('props: any')) {
    content = content.replace(/export\s+default\s+function\s+([A-Za-z0-9_]+)Wrapped\s*\(\s*props\s*:\s*any\s*\)/g, (match, p1) => {
      return "export default function " + p1 + "Wrapped(props: Parameters<typeof " + p1 + ">[0])";
    });
    fs.writeFileSync(file, content, 'utf8');
    console.log('Fixed any in ' + path.basename(file));
  }
});
