import fs from 'fs';

const filePath = 'src/lib/firebase.ts';
let content = fs.readFileSync(filePath, 'utf8');

const targetRegex = /import\('firebase\/analytics'\)\.then\(\(\{ getAnalytics \}\) => \{\s+_analytics = getAnalytics\(app\);\s+\}\)/;
const replaceStr = `import('firebase/analytics').then(({ getAnalytics, isSupported }) => {
        isSupported().then(supported => {
            if (supported) {
                _analytics = getAnalytics(app);
            }
        }).catch(() => {});
    })`;

content = content.replace(targetRegex, replaceStr);

fs.writeFileSync(filePath, content);
console.log('Firebase analytics isSupported check added.');
