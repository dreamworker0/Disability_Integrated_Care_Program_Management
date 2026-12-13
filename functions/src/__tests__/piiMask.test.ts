/**
 * piiMask — Discord(세 서비스 공용 외부 채널)로 가는 개인정보 가림 회귀 테스트 (2026-12-13 보안 점검)
 */
import { maskEmail, maskName, maskPhone, redactPiiContext } from "../utils/piiMask";

describe("piiMask", () => {
    it("휴대폰 번호는 앞 3자리와 끝 2자리만 남긴다", () => {
        expect(maskPhone("010-1234-5678")).toBe("010****78");
        expect(maskPhone("01012345678")).toBe("010****78");
        expect(maskPhone("123")).toBe("***");
        expect(maskPhone(undefined)).toBe("***");
    });

    it("이메일은 앞 2글자와 도메인만 남긴다", () => {
        expect(maskEmail("asker@example.com")).toBe("as***@example.com");
        expect(maskEmail("a@x.kr")).toBe("a***@x.kr");
        expect(maskEmail("no-at")).toBe("***");
        expect(maskEmail(42)).toBe("***");
    });

    it("이름은 첫 글자만 남긴다", () => {
        expect(maskName("홍길동")).toBe("홍**");
        expect(maskName("김")).toBe("김*");
        expect(maskName("  ")).toBe("***");
        expect(maskName(null)).toBe("***");
    });

    it("오류 경보 문맥에서 이메일·전화번호 키의 값을 가리고 나머지는 그대로 둔다", () => {
        const ctx = {
            function: "submitOrgApplication",
            email: "apply@example.com",
            applicantEmail: "boss@org.kr",
            applicantPhone: "010-1111-2222",
            orgId: "org-1",
            extra: { userEmail: "u@x.com", count: 3 },
        };

        const out = redactPiiContext(ctx);

        expect(out).toEqual({
            function: "submitOrgApplication",
            email: "ap***@example.com",
            applicantEmail: "bo***@org.kr",
            applicantPhone: "010****22",
            orgId: "org-1",
            extra: { userEmail: "u***@x.com", count: 3 },
        });
        // 원본은 바꾸지 않는다
        expect(ctx.email).toBe("apply@example.com");
    });
});
