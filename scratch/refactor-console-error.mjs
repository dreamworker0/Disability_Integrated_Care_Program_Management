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
  if (file.endsWith('logger.ts')) return; // Skip the logger itself

  let content = fs.readFileSync(file, 'utf8');
  if (!content.includes('console.error')) return;

  let changed = false;

  const regex = /console\.error\s*\(([\s\S]*?)\)(;?)/g;
  content = content.replace(regex, (match, args, semi) => {
    changed = true;
    let toastMessage = "'오류가 발생했습니다.'";
    
    const argsArray = args.split(',').map(s => s.trim());
    if (argsArray.length > 0) {
      const firstArg = argsArray[0];
      if (/^['"`]/.test(firstArg)) {
          toastMessage = firstArg;
      }
    }

    return `(logger.error(${args}), toast.error(${toastMessage}))${semi}`;
  });

  if (changed) {
    modifiedCount++;
    if (!content.includes("import { toast }") && !content.includes("import toast")) {
      const lastImportIndex = content.lastIndexOf('import ');
      if (lastImportIndex !== -1) {
        const endOfLine = content.indexOf('\n', lastImportIndex);
        content = content.slice(0, endOfLine + 1) + "import { toast } from 'react-hot-toast';\n" + content.slice(endOfLine + 1);
      } else {
        content = "import { toast } from 'react-hot-toast';\n" + content;
      }
    }

    if (!content.includes("import { logger }")) {
      const loggerDir = path.join(srcDir, 'lib');
      let relativePath = path.relative(path.dirname(file), path.join(loggerDir, 'logger'));
      relativePath = relativePath.replace(/\\/g, '/');
      if (!relativePath.startsWith('.')) relativePath = './' + relativePath;

      const lastImportIndex = content.lastIndexOf('import ');
      if (lastImportIndex !== -1) {
        const endOfLine = content.indexOf('\n', lastImportIndex);
        content = content.slice(0, endOfLine + 1) + `import { logger } from '${relativePath}';\n` + content.slice(endOfLine + 1);
      } else {
        content = `import { logger } from '${relativePath}';\n` + content;
      }
    }

    fs.writeFileSync(file, content, 'utf8');
  }
});

console.log(`Modified ${modifiedCount} files.`);
