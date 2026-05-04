import admin from 'firebase-admin';

// 로컬 에뮬레이터 포트 설정
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

if (!admin.apps?.length) {
    admin.initializeApp({ projectId: 'demo-project' });
}

const db = admin.firestore();
const auth = admin.auth();

async function seed() {
    console.log("🌱 데이터 시딩 시작...");
    const orgId = "org-demo-123";

    // 1. 조직 생성
    await db.collection("organizations").doc(orgId).set({
        name: "테스트 장애인주간활동센터",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    console.log(" - 조직 생성 완료");

    // 2. 관리자 및 직원 생성
    const users = [
        { uid: "admin-123", email: "admin@test.com", password: "password", role: "admin", name: "관리자김" },
        { uid: "emp-123", email: "employee@test.com", password: "password", role: "employee", name: "직원이" },
        { uid: "emp-456", email: "employee2@test.com", password: "password", role: "employee", name: "직원박" }
    ];

    for (const u of users) {
        try {
            await auth.createUser({ uid: u.uid, email: u.email, password: u.password, displayName: u.name });
        } catch (e: unknown) {
            const err = e as { code?: string };
            if (err.code !== 'auth/uid-already-exists') {
                console.error("Auth Error:", e);
            }
        }
        await db.collection("users").doc(u.uid).set({
            email: u.email,
            displayName: u.name,
            role: u.role,
            organizationId: orgId,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
    }
    console.log(" - 유저 생성 완료");

    // 3. 당사자 (Clients) 생성
    const clients = [
        { id: "client-1", name: "홍길동", disabilityType: "발달장애", assignedStaffUids: ["emp-123"] },
        { id: "client-2", name: "이순신", disabilityType: "지체장애", assignedStaffUids: ["emp-123"] },
        { id: "client-3", name: "강감찬", disabilityType: "발달장애", assignedStaffUids: ["emp-456"] },
    ];

    for (const c of clients) {
        await db.collection("clients").doc(c.id).set({
            organizationId: orgId,
            name: c.name,
            disabilityType: c.disabilityType,
            assignedStaffUids: c.assignedStaffUids,
            status: "active",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
    }
    console.log(" - 당사자 생성 완료");

    // 4. 활동 계획 (Activity Plans) 생성
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    
    // 테스트용 데이터
    const plans = [
        {
            organizationId: orgId,
            staffUid: "emp-123",
            staffName: "직원이",
            clientId: "client-1",
            clientName: "홍길동",
            date: today,
            startTime: "09:00",
            endTime: "12:00",
            timeSlot: "오전",
            planTitle: "오전 미술 활동",
            status: "completed",
            recordDetail: "미술 활동에 잘 참여하셨습니다.",
            actualStartTime: "09:10",
            actualEndTime: "11:50",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        {
            organizationId: orgId,
            staffUid: "emp-123",
            staffName: "직원이",
            clientId: "client-2",
            clientName: "이순신",
            date: today,
            startTime: "13:00",
            endTime: "16:00",
            timeSlot: "오후",
            planTitle: "오후 체육 활동",
            status: "planned",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
        }
    ];

    for (const p of plans) {
        await db.collection("activityPlans").add(p);
    }
    console.log(" - 활동 계획 생성 완료");

    console.log("✅ 데이터 시딩 완료!");
}

seed().then(() => process.exit(0)).catch(e => {
    console.error(e);
    process.exit(1);
});
