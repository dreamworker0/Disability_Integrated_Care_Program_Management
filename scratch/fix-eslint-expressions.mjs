import fs from 'fs';
import path from 'path';

const srcDir = path.join('d:', 'app', 'Disability_Weekly_Activity_Record_Management', 'src');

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

const files = getFiles(srcDir).filter(f => f.endsWith('.ts') || f.endsWith('.tsx'));

let modifiedCount = 0;

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  let changed = false;

  const regex = /\(logger\.error\(([\s\S]*?)\),\s*toast\.error\(([\s\S]*?)\)\)/g;
  content = content.replace(regex, (match, loggerArgs, toastArgs) => {
    changed = true;
    return `{ logger.error(${loggerArgs}); toast.error(${toastArgs}); }`;
  });

  if (changed) {
    modifiedCount++;
    fs.writeFileSync(file, content, 'utf8');
  }
});

console.log(`Modified ${modifiedCount} files.`);
