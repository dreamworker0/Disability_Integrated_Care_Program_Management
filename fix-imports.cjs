const fs = require('fs');
const path = require('path');

const srcDir = path.join(__dirname, 'functions', 'src');
const dirsToProcess = ['api', 'triggers', 'scheduler', 'scripts', 'caching'];
const utilsModules = ['discord', 'rateLimit', 'constants', 'helpers', 'sentry', 'sendNotification', 'sendAlimtalk', 'calendarSync', 'faqData', 'createAuthenticatedProxy'];

function processDir(dir) {
    const fullPath = path.join(srcDir, dir);
    if (!fs.existsSync(fullPath)) return;
    
    const files = fs.readdirSync(fullPath).filter(f => f.endsWith('.ts'));
    for (const file of files) {
        const filePath = path.join(fullPath, file);
        let content = fs.readFileSync(filePath, 'utf8');
        let changed = false;

        for (const u of utilsModules) {
            const regexDouble = new RegExp(`"\\./${u}"`, 'g');
            const regexSingle = new RegExp(`'\\./${u}'`, 'g');
            if (content.match(regexDouble) || content.match(regexSingle)) {
                content = content.replace(regexDouble, `"../utils/${u}"`);
                content = content.replace(regexSingle, `'../utils/${u}'`);
                changed = true;
            }
        }
        
        const csRegexDouble = new RegExp(`"\\./calendarSchedule"`, 'g');
        const csRegexSingle = new RegExp(`'\\./calendarSchedule'`, 'g');
        if (content.match(csRegexDouble) || content.match(csRegexSingle)) {
            content = content.replace(csRegexDouble, `"../scheduler/calendarSchedule"`);
            content = content.replace(csRegexSingle, `'../scheduler/calendarSchedule'`);
            changed = true;
        }

        if (changed) {
            fs.writeFileSync(filePath, content, 'utf8');
            console.log(`Updated: ${dir}/${file}`);
        }
    }
}

dirsToProcess.forEach(processDir);
