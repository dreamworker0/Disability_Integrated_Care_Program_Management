---
name: deploy
description: 문서 갱신 및 Firebase 배포 파이프라인 (Hosting, Functions, Rules) 대화형 선택 실행
---

# 통합 배포 (Deploy) 워크플로우

Hosting (프론트엔드), Functions (백엔드), Firestore Rules (보안 규칙 및 인덱스) 중 배포가 필요한 항목을 선택하여 배포를 진행할 수 있는 대화형 스크립트를 실행합니다.

## 대화형 배포 스크립트 실행
아래 스크립트를 실행하면 CLI 프롬프트가 나타나 어떤 항목을 배포할지 선택할 수 있습니다. 

// turbo
```bash
node -e "
const readline = require('readline');
const { execSync } = require('child_process');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

console.log('\x1b[36m==================================\x1b[0m');
console.log('\x1b[1m🔥 Firebase 통합 배포 매니저\x1b[0m');
console.log('\x1b[36m==================================\x1b[0m');
console.log('배포할 항목의 번호를 쉼표로 구분하여 입력하세요. (예: 1,3)');
console.log('  1. Hosting (프론트엔드 앱)');
console.log('  2. Functions (백엔드 스케줄러/트리거)');
console.log('  3. Firestore (보안 규칙 및 인덱스)');
console.log('  4. \x1b[32m모두 배포\x1b[0m');
console.log('  0. 취소');

rl.question('\n\x1b[33m선택 > \x1b[0m', (answer) => {
  let targets = [];
  
  if (answer.includes('0')) {
    console.log('배포가 취소되었습니다.');
    rl.close();
    return;
  }
  
  if (answer.includes('4')) {
    targets.push('hosting', 'functions', 'firestore');
  } else {
    if (answer.includes('1')) targets.push('hosting');
    if (answer.includes('2')) targets.push('functions');
    if (answer.includes('3')) targets.push('firestore');
  }
  
  if (targets.length === 0) {
    console.log('\x1b[31m선택된 항목이 없거나 잘못된 입력입니다. 취소합니다.\x1b[0m');
    rl.close();
    return;
  }
  
  const onlyFlag = targets.join(',');
  
  try {
    // 프론트엔드 호스팅이 포함된 경우 반드시 빌드를 선행
    if (targets.includes('hosting')) {
      console.log('\n\x1b[36m실행 중: npm run build ...\x1b[0m\n');
      execSync('npm run build', { stdio: 'inherit' });
    }

    const cmd = \`npx firebase deploy --only \${onlyFlag}\`;
    console.log(\`\n\x1b[36m실행 중: \${cmd} ...\x1b[0m\n\`);
    
    execSync(cmd, { stdio: 'inherit' });
    console.log('\n\x1b[32m✅ 배포가 성공적으로 완료되었습니다!\x1b[0m');
  } catch (err) {
    console.error('\n\x1b[31m❌ 배포 중 오류 발생:\x1b[0m', err.message);
  }
  rl.close();
});
"
```
