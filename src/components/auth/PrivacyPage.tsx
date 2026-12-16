import { useNavigate } from 'react-router-dom';
import SEOHead from '../common/SEOHead';

export default function PrivacyPage() {
    const navigate = useNavigate();

    return (
        <div className="min-h-screen bg-gradient-to-br from-surface-50 to-primary-50 dark:from-surface-950 dark:to-surface-900 py-8 px-4">
            <SEOHead
                title="개인정보 처리방침"
                description="장애인통합돌봄앱 서비스의 개인정보 수집·이용·보호에 관한 방침입니다."
                path="/privacy"
            />
            <div className="w-full max-w-2xl mx-auto animate-fade-in">
                {/* 뒤로가기 */}
                <button
                    onClick={() => navigate(-1)}
                    className="flex items-center gap-1.5 text-sm text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-300 mb-6 transition-colors"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                    </svg>
                    돌아가기
                </button>

                <div className="bg-white dark:bg-surface-800 rounded-2xl shadow-glass p-6 md:p-8 space-y-8">
                    <div className="text-center border-b border-surface-100 dark:border-surface-700 pb-6">
                        <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 mb-1">개인정보 처리방침</h1>
                        <p className="text-sm text-surface-500 dark:text-surface-400">시행일: 2026년 2월 1일</p>
                    </div>

                    {/* 제1조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제1조 (수집하는 개인정보 항목)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-3">
                            <p>서비스는 다음의 개인정보를 수집합니다.</p>

                            <div className="bg-surface-50 dark:bg-surface-900/50 rounded-xl p-4 space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">필수 수집 항목</p>
                                <ul className="list-disc list-inside space-y-1 ml-2">
                                    <li>이메일 주소 (Google 로그인을 통해 자동 수집)</li>
                                    <li>직원 및 대상자의 이름, 성별, 장애유형, 생년월일</li>
                                </ul>
                            </div>

                            <div className="bg-surface-50 dark:bg-surface-900/50 rounded-xl p-4 space-y-2">
                                <p className="font-medium text-surface-700 dark:text-surface-300">선택 수집 항목</p>
                                <ul className="list-disc list-inside space-y-1 ml-2">
                                    <li>연락처(전화번호) (직원 등록 및 알림 발송 시)</li>
                                    <li>대상자의 특이사항 및 복용 약물 정보</li>
                                </ul>
                            </div>

                            <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 dark:bg-blue-900/20 dark:border-blue-800">
                                <p className="font-medium text-blue-800 dark:text-blue-300 mb-1">🔒 비밀번호 미저장</p>
                                <p className="text-blue-700 dark:text-blue-400 text-xs">
                                    본 서비스는 Google OAuth 2.0을 통해 인증하며,
                                    비밀번호를 직접 저장하거나 관리하지 않습니다.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* 제2조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제2조 (개인정보의 이용 목적)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>서비스 이용자 식별 및 인증</li>
                                <li>장애인 통합돌봄 서비스 계획 수립 및 관리</li>
                                <li>활동지원 기록부 작성 및 통계 처리</li>
                                <li>서비스 운영 관련 주요 공지사항 전달</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제3조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제3조 (AI 처리 및 데이터 보존)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-3">
                            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 dark:bg-amber-900/20 dark:border-amber-800">
                                <p className="font-medium text-amber-800 dark:text-amber-300 mb-2">📄 증빙서류 처리</p>
                                <ul className="list-disc list-inside space-y-1 ml-2 text-amber-700 dark:text-amber-400 text-xs">
                                    <li>증빙서류(고유번호증/사업자등록증)는 기관 신청 심사 목적으로만 사용됩니다.</li>
                                    <li>Anthropic Claude API(장애 시 Google Gemini API)를 통해 AI가 문서 유형을 판별하고 기관 정보를 안전하게 추출합니다.</li>
                                    <li>&apos;AI에게 묻기&apos; 질문과 &apos;의견 보내기&apos; 내용(첨부 이미지 포함)도 답변 작성을 위해 같은 AI로 전달됩니다.</li>
                                    <li>업로드된 사본은 Firebase Storage에 암호화되어 저장되며, <strong>심사 완료 후 30일 경과 시 자동 삭제</strong>됩니다.</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* 제4조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제4조 (데이터 소유권 및 보존)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed space-y-3">
                            <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 dark:bg-green-900/20 dark:border-green-800">
                                <p className="font-medium text-green-800 dark:text-green-300 mb-2">🏢 데이터 소유</p>
                                <p className="text-green-700 dark:text-green-400 text-xs">
                                    서비스 내 모든 활동 기록 및 개인정보 데이터는 <strong>해당 기관의 소유 및 책임</strong> 하에 있습니다.
                                    기관장이 데이터의 완전한 삭제를 요청하면, 해당 기관의 데이터는 복구 불가능하게 삭제됩니다.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* 제5조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제5조 (민감 정보 정책)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <div className="bg-purple-50 border border-purple-200 rounded-xl px-4 py-3 dark:bg-purple-900/20 dark:border-purple-800">
                                <p className="font-medium text-purple-800 dark:text-purple-300 mb-2">👥 장애 유형 및 특이사항 보호</p>
                                <ul className="list-disc list-inside space-y-1 ml-2 text-purple-700 dark:text-purple-400 text-xs">
                                    <li>이용자의 장애 유형, 복용 약물 등 민감정보는 서비스 제공에 필수적인 최소한의 목적으로만 활용됩니다.</li>
                                    <li>소속 기관의 권한을 가진 관리자 및 매칭된 활동지원사에게만 제한적으로 노출됩니다.</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* 제6조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제6조 (개인정보의 제3자 제공)</h2>
                        <p className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            서비스는 원칙적으로 이용자의 개인정보를 외부에 제공하지 않습니다.
                            다만, 관련 법령에 의거하여 권한 있는 수사기관 등의 적법한 요구가 있을 경우 예외로 합니다.
                        </p>
                    </section>

                    {/* 제7조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제7조 (개인정보의 파기)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>기관 삭제 또는 이용자 탈퇴 시 해당 계정과 연결된 프로필 정보는 완전히 삭제됩니다.</li>
                                <li>단, 관계 법령에 따라 일정 기간 보존이 필요한 정보는 안전하게 보관 후 파기됩니다.</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제8조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제8조 (이용자의 권리)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>이용자는 자신의 개인정보 열람, 정정, 삭제를 요청할 수 있습니다.</li>
                                <li>기관관리자는 소속 직원 및 클라이언트 정보를 관리할 수 있습니다.</li>
                                <li>개인정보 관련 문의는 서비스 내 건의하기 기능을 통해 접수할 수 있습니다.</li>
                            </ul>
                        </div>
                    </section>

                    {/* 제9조 */}
                    <section className="space-y-3">
                        <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">제9조 (개인정보 보호 조치)</h2>
                        <div className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed">
                            <ul className="list-disc list-inside space-y-1 ml-2">
                                <li>모든 데이터 전송은 HTTPS(SSL/TLS)로 암호화됩니다.</li>
                                <li>Firebase 보안 규칙을 통해 기관 간 데이터가 완전히 격리됩니다.</li>
                                <li>역할 기반 접근 제어(시스템 관리자, 기관관리자, 활동지원사)로 권한이 분리 관리됩니다.</li>
                            </ul>
                        </div>
                    </section>

                    <div className="border-t border-surface-100 dark:border-surface-700 pt-4 text-center">
                        <p className="text-xs text-surface-500 dark:text-surface-400">본 개인정보 처리방침은 2026년 2월 1일부터 시행됩니다.</p>
                    </div>
                </div>
            </div>
        </div>
    );
}
