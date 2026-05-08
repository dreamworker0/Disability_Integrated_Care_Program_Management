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

  if (content.includes('ErrorBoundary')) {
    console.log(`Skipped ${path.basename(file)} (Already has ErrorBoundary)`);
    return;
  }

  let match = content.match(/export\s+default\s+function\s+([A-Za-z0-9_]+)/);
  if (match) {
    const compName = match[1];
    
    // Replace export default function with function
    content = content.replace(new RegExp(`export\\s+default\\s+function\\s+${compName}`), `function ${compName}`);
    
    // Calculate import path
    const commonDir = path.join('d:', 'app', 'Disability_Weekly_Activity_Record_Management', 'src', 'components', 'common');
    let relativePath = path.relative(path.dirname(file), path.join(commonDir, 'ErrorBoundary')).replace(/\\/g, '/');
    if (!relativePath.startsWith('.')) relativePath = './' + relativePath;

    // Insert import
    const lastImportIndex = content.lastIndexOf('import ');
    if (lastImportIndex !== -1) {
      const endOfLine = content.indexOf('\n', lastImportIndex);
      content = content.slice(0, endOfLine + 1) + `import ErrorBoundary from '${relativePath}';\n` + content.slice(endOfLine + 1);
    } else {
      content = `import ErrorBoundary from '${relativePath}';\n` + content;
    }
    
    // Add Wrapper
    content += `\n\nexport default function ${compName}Wrapped(props: any) {\n  return (\n    <ErrorBoundary>\n      <${compName} {...props} />\n    </ErrorBoundary>\n  );\n}\n`;

    fs.writeFileSync(file, content, 'utf8');
    console.log(`Wrapped ${path.basename(file)}`);
  } else {
    // try to find `const Comp = ...; export default Comp;`
    let exportMatch = content.match(/export\s+default\s+([A-Za-z0-9_]+)/);
    if (exportMatch) {
        const compName = exportMatch[1];
        if (compName !== 'memo' && compName !== 'function') {
            content = content.replace(new RegExp(`export\\s+default\\s+${compName};?`), '');
            const commonDir = path.join('d:', 'app', 'Disability_Weekly_Activity_Record_Management', 'src', 'components', 'common');
            let relativePath = path.relative(path.dirname(file), path.join(commonDir, 'ErrorBoundary')).replace(/\\/g, '/');
            if (!relativePath.startsWith('.')) relativePath = './' + relativePath;

            const lastImportIndex = content.lastIndexOf('import ');
            if (lastImportIndex !== -1) {
                const endOfLine = content.indexOf('\n', lastImportIndex);
                content = content.slice(0, endOfLine + 1) + `import ErrorBoundary from '${relativePath}';\n` + content.slice(endOfLine + 1);
            } else {
                content = `import ErrorBoundary from '${relativePath}';\n` + content;
            }

            content += `\n\nexport default function ${compName}Wrapped(props: any) {\n  return (\n    <ErrorBoundary>\n      <${compName} {...props} />\n    </ErrorBoundary>\n  );\n}\n`;
            
            fs.writeFileSync(file, content, 'utf8');
            console.log(`Wrapped ${path.basename(file)} (Variable pattern)`);
        } else {
            console.log(`Could not wrap ${path.basename(file)} - complex default export`);
        }
    } else {
        console.log(`Could not find default export in ${path.basename(file)}`);
    }
  }
});
