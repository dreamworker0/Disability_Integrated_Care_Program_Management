import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from './src/lib/firebase'; // Adjust path if needed

async function main() {
  console.log('--- Starting DB Check ---');
  try {
    const usersRef = collection(db, 'users');
    const q = query(usersRef, where('email', '==', 'tester@socialprism.co.kr'));
    const snapshot = await getDocs(q);
    if (snapshot.empty) {
      console.log('User not found in users collection');
      process.exit(0);
    }
    
    snapshot.forEach(async (doc) => {
      const user = doc.data();
      console.log('Found User ID (Doc ID):', doc.id);
      console.log('User Data:', user);
      
      if (user.organizationId) {
        console.log(`\n--- Fetching matchings for org: ${user.organizationId} ---`);
        const matchingsRef = collection(db, 'organizations', user.organizationId, 'classMatchings');
        const snap = await getDocs(matchingsRef);
        const matchings: any[] = [];
        snap.forEach(d => matchings.push({ id: d.id, ...d.data() }));
        
        console.log('Total matchings in this org:', matchings.length);
        
        // Print 2026-05 matchings specifically to see staffId format
        const mayMatchings = matchings.filter(m => m.yearMonth === '2026-05');
        console.log('\n2026-05 Matchings:');
        mayMatchings.forEach(m => {
          console.log(`- Group: ${m.group}, StaffId: ${m.staffId}, BenId: ${m.beneficiaryId}`);
        });

        // Filter by user doc id or uid
        const myMatchings = matchings.filter(m => m.staffId === doc.id || m.staffId === user.uid);
        console.log(`\nMy Matchings (staffId == ${doc.id} or ${user.uid}):`, myMatchings.length);
        
        process.exit(0);
      } else {
        console.log('No organizationId for user');
        process.exit(0);
      }
    });
  } catch (e) {
    console.error('Error:', e);
    process.exit(1);
  }
}

main();
