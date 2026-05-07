/**
 * EmployeeManager — 직원 관리 페이지
 * 로직은 useEmployeeManager 훅 사용
 * Phase 29: 활성/가입대기/비활성 직원을 하나의 통합 목록으로 표시
 */
import { useState } from 'react';
import useEmployeeManager from '../../hooks/useEmployeeManager';
import { useAuth } from '../../hooks/useAuth';
import { SkeletonList, SkeletonBox } from '../common/Skeleton';
import { Users, Building2, Plus } from 'lucide-react';

export default function EmployeeManager() {
    const {
        organization, loading,
        showAddForm, setShowAddForm,
        newEmployee, setNewEmployee,
        copiedType, regenerating,
        editingId, setEditingId, editForm, setEditForm,
        searchQuery, setSearchQuery,
        filteredUnifiedList, stats,
        handleAddEmployee, handleCopyInviteCode, handleRegenerateCode,
        handleEditEmployee, handleSaveEdit, handleDeleteEmployee, handleChangeRole,
        handleDeletePreRegistered, handleRestoreEmployee,
        handleAddDepartment, handleDeleteDepartment, handleEditDepartment,
    } = useEmployeeManager();
    const { userData } = useAuth();
    const selfUid = userData?.uid;
    const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);

    // 즉석 부서 추가 모달 상태
    const [showDeptModal, setShowDeptModal] = useState(false);
    const [newDeptName, setNewDeptName] = useState('');
    const [editingDept, setEditingDept] = useState<string | null>(null);
    const [editDeptName, setEditDeptName] = useState('');

    const selectedEmployee = filteredUnifiedList.find(m => m.id === selectedEmployeeId);

    if (loading) {
        return (
            <div className="w-full mx-auto animate-fade-in">
                <SkeletonBox className="h-7 w-28 mb-1" />
                <SkeletonBox className="h-4 w-40 mb-6" />
                <SkeletonList count={4} />
            </div>
        );
    }

    return (
        <div className="w-full mx-auto animate-fade-in">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-50 flex items-center gap-2">
                        <Users className="w-6 h-6 text-primary-500" />
                        직원 관리
                    </h1>
                    <p className="text-sm text-surface-500 dark:text-surface-400 mt-1">
                        총 {stats.total}명
                        {stats.active > 0 && <> · 활성 {stats.active}명</>}
                        {stats.pending > 0 && <> · <span className="text-amber-600 dark:text-amber-400">가입 대기 {stats.pending}명</span></>}
                        {stats.disabled > 0 && <> · <span className="text-red-500 dark:text-red-400">비활성 {stats.disabled}명</span></>}
                    </p>
                </div>
                <div className="flex gap-2 w-full sm:w-auto">
                    <button onClick={() => setShowDeptModal(true)} className="btn btn-outline w-full sm:w-auto shadow-sm">
                        <Building2 className="w-4 h-4 mr-2" />
                        부서팀 관리
                    </button>
                    <button onClick={() => setShowAddForm(true)} className="btn btn-primary w-full sm:w-auto shadow-sm">
                        <Plus className="w-4 h-4 mr-2" />
                        직원 사전 등록
                    </button>
                </div>
            </div>

            {/* 초대 링크 섹션 */}
            <div className="glass-card p-4 mb-4">
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-surface-600 dark:text-surface-400">직원 초대</h3>
                        <button onClick={handleRegenerateCode} disabled={regenerating} className="btn-ghost btn-sm text-surface-400 hover:text-amber-600" title="초대 코드 재발급">
                            <svg className={`w-4 h-4 ${regenerating ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182" />
                            </svg>
                        </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-1">
                        {/* 초대 링크 */}
                        <div className="sm:col-span-2 bg-surface-50 dark:bg-surface-800/50 rounded-lg border border-surface-200 dark:border-surface-700/50 px-3 py-2 flex flex-col justify-center relative group overflow-hidden">
                            <div className="flex items-center justify-between mb-1">
                                <span className="text-[11px] font-semibold text-surface-500">초대 링크</span>
                                <button onClick={() => handleCopyInviteCode('link')} className={`text-xs flex items-center gap-1 transition-colors ${copiedType === 'link' ? 'text-accent-600 dark:text-accent-400 font-medium' : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'}`}>
                                    {copiedType === 'link' ? (
                                        <>
                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                                            복사됨
                                        </>
                                    ) : (
                                        <>
                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244" /></svg>
                                            링크 복사
                                        </>
                                    )}
                                </button>
                            </div>
                            <div className="font-mono text-sm text-surface-700 dark:text-surface-300 break-all select-all pr-2">
                                https://disability-record-app.web.app?code={organization?.inviteCode || '------'}
                            </div>
                        </div>

                        {/* 초대 코드 */}
                        <div className="bg-surface-50 dark:bg-surface-800/50 rounded-lg border border-surface-200 dark:border-surface-700/50 px-3 py-2 flex flex-col justify-center">
                            <div className="flex items-center justify-between mb-1">
                                <span className="text-[11px] font-semibold text-surface-500">기관 코드</span>
                                <button onClick={() => handleCopyInviteCode('code')} className={`text-[11px] flex items-center gap-1 transition-colors ${copiedType === 'code' ? 'text-accent-600 dark:text-accent-400 font-medium' : 'text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200'}`}>
                                    {copiedType === 'code' ? (
                                        <>
                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                                            복사됨
                                        </>
                                    ) : (
                                        <>
                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 0 1-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 0 1 1.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 0 0-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 0 1-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 0 0-3.375-3.375h-1.5a1.125 1.125 0 0 1-1.125-1.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H9.75" /></svg>
                                            코드 복사
                                        </>
                                    )}
                                </button>
                            </div>
                            <div className="font-mono text-lg font-bold text-primary-600 dark:text-primary-400 select-all">
                                {organization?.inviteCode || '------'}
                            </div>
                        </div>
                    </div>
                    <p className="text-xs text-surface-400 mt-1">이 링크 또는 기관 코드를 소속 직원에게 공유해 주세요. 직원 가입 시 자동으로 연결됩니다.</p>
                </div>
            </div>

            {/* 직원 사전 등록 폼 모달 */}
            {showAddForm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
                    <div className="glass-card p-6 w-full max-w-md animate-scale-in">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-lg font-semibold text-surface-900 dark:text-surface-100">직원 사전 등록</h3>
                            <button
                                type="button"
                                onClick={() => setShowAddForm(false)}
                                className="p-1.5 rounded-lg text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:text-surface-300 dark:hover:bg-surface-700 transition-colors"
                                aria-label="닫기"
                            >
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                        <p className="text-sm text-surface-500 dark:text-surface-400 mb-4">
                            직원 이름과 이메일을 미리 등록하면, 초대 코드로 가입 시 자동으로 이름이 설정됩니다.
                        </p>
                        <form onSubmit={handleAddEmployee} className="space-y-4">
                            <div>
                                <label className="label">이름 <span className="text-red-500">*</span></label>
                                <input type="text" value={newEmployee.name} onChange={e => setNewEmployee({ ...newEmployee, name: e.target.value })} className="input" placeholder="홍길동" required autoFocus />
                            </div>
                            <div>
                                <label className="label">이메일 <span className="text-red-500">*</span></label>
                                <input type="email" value={newEmployee.email} onChange={e => setNewEmployee({ ...newEmployee, email: e.target.value })} className="input" placeholder="example@gmail.com" required />
                            </div>
                            <div className="flex gap-3 pt-2">
                                <button type="button" onClick={() => setShowAddForm(false)} className="btn-secondary flex-1">취소</button>
                                <button type="submit" className="btn-primary flex-1">등록</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <div className="flex flex-col lg:flex-row gap-6 items-start">
                {/* 좌측 리스트 영역 */}
                <div className="flex-1 w-full flex flex-col gap-4">
                    {/* 검색 */}
                    {stats.total > 0 && (
                        <div className="relative">
                            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                            </svg>
                            <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="input pl-10" placeholder="이름, 이메일 검색" />
                        </div>
                    )}

                    {/* 통합 직원 목록 */}
                    {stats.total === 0 ? (
                        <div className="glass-card p-12 text-center">
                            <svg className="w-16 h-16 mx-auto text-surface-200 mb-4" fill="none" viewBox="0 0 24 24" strokeWidth={1} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z" />
                            </svg>
                            <p className="text-surface-400 text-lg font-medium">등록된 직원이 없습니다</p>
                            <p className="text-sm text-surface-300 mt-1">초대 링크를 직원들에게 공유하세요</p>
                        </div>
            ) : filteredUnifiedList.length === 0 ? (
                <div className="glass-card p-12 text-center">
                    <div className="text-4xl mb-3">🔍</div>
                    <p className="text-surface-400 font-medium">검색 결과가 없습니다</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredUnifiedList.map((member) => {
                        const isSelf = member.memberStatus === 'active' && member.id === selfUid;
                        const isActive = member.memberStatus === 'active';
                        const isPending = member.memberStatus === 'pending';
                        const isDisabled = member.memberStatus === 'disabled';

                        // 아바타 색상
                        const avatarBg = isDisabled
                            ? 'bg-red-50 dark:bg-red-900/30'
                            : isPending
                                ? 'bg-amber-50 dark:bg-amber-900/30'
                                : 'bg-primary-100';
                        const avatarText = isDisabled
                            ? 'text-red-600 dark:text-red-400'
                            : isPending
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-primary-700';

                        // 카드 테두리
                        const cardBorder = isDisabled
                            ? 'border-l-4 border-red-400 dark:border-red-500'
                            : isPending
                                ? 'border-l-4 border-amber-400 dark:border-amber-500'
                                : '';
                        const cardOpacity = (isDisabled || isPending) ? 'opacity-80' : '';

                        return (
                            <div 
                                key={`${member.memberStatus}-${member.id}`} 
                                className={`glass-card p-4 hover:shadow-glass-lg transition-all cursor-pointer ${cardBorder} ${cardOpacity} ${selectedEmployeeId === member.id ? 'ring-2 ring-primary-500 bg-primary-50/50 dark:bg-primary-900/20' : ''}`}
                                onClick={() => setSelectedEmployeeId(member.id)}
                            >
                                    <div className="flex items-center gap-4">
                                        {/* 아바타 */}
                                        <div className={`w-10 h-10 rounded-full ${avatarBg} flex items-center justify-center ${avatarText} font-bold flex-shrink-0`}>
                                            {(member.name || member.email || '?')[0]?.toUpperCase()}
                                        </div>

                                        {/* 정보 */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <p className="font-medium text-surface-900 dark:text-surface-100 truncate">{member.name || '(이름 없음)'}</p>
                                                {isActive && (
                                                    <span className={`badge ${member.role === 'admin' ? 'badge-primary' : 'badge-neutral'}`}>
                                                        {member.role === 'admin' ? '관리자' : '직원'}
                                                    </span>
                                                )}
                                                {isPending && (
                                                    <span className="badge bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 text-xs">가입 대기</span>
                                                )}
                                                {isDisabled && (
                                                    <span className="badge bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400 text-xs">비활성</span>
                                                )}
                                                {isSelf && <span className="badge badge-neutral text-xs">나</span>}
                                            </div>
                                            {member.email && <p className="text-sm text-surface-400 truncate">{member.email}</p>}
                                        </div>

                                        {/* 액션 버튼 */}
                                        <div className="flex items-center gap-1 flex-shrink-0">
                                            {/* 활성 직원: 역할 변경 + 편집 + 비활성화 */}
                                            {isActive && (
                                                <>
                                                    <select
                                                        value={member.role || 'employee'}
                                                        onChange={(e) => handleChangeRole(member.original, e.target.value as import('../../types').UserRole)}
                                                        onClick={(e) => e.stopPropagation()}
                                                        disabled={isSelf}
                                                        title={isSelf ? '자신의 역할은 변경할 수 없습니다' : ''}
                                                        className={`text-xs border border-surface-200 dark:border-surface-600 rounded-lg px-2 py-1 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-400 focus:outline-none focus:ring-2 focus:ring-primary-500/30 ${isSelf ? 'opacity-40 cursor-not-allowed' : ''}`}
                                                    >
                                                        <option value="employee">직원</option>
                                                        <option value="admin">관리자</option>
                                                    </select>
                                                    <button 
                                                        onClick={(e) => { e.stopPropagation(); handleEditEmployee(member.original); }} 
                                                        className="btn-icon btn-sm text-surface-400 hover:text-primary-600"
                                                    >
                                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" />
                                                        </svg>
                                                    </button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); handleDeleteEmployee(member.original); }}
                                                        disabled={isSelf}
                                                        title={isSelf ? '자기 자신은 삭제할 수 없습니다' : ''}
                                                        className={`btn-icon btn-sm ${isSelf ? 'text-surface-200 cursor-not-allowed' : 'text-surface-400 hover:text-red-500'}`}
                                                    >
                                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                                                        </svg>
                                                    </button>
                                                </>
                                            )}

                                            {/* 가입 대기: 삭제만 */}
                                            {isPending && (
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); handleDeletePreRegistered(member.id); }}
                                                    className="btn-icon btn-sm text-surface-400 hover:text-red-500"
                                                    title="사전 등록 취소"
                                                >
                                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                                        <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                                                    </svg>
                                                </button>
                                            )}

                                            {/* 비활성: 활성화만 */}
                                            {isDisabled && (
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); handleRestoreEmployee(member.original); }}
                                                    className="btn-sm text-xs px-3 py-1.5 bg-accent-50 text-accent-700 hover:bg-accent-100 dark:bg-accent-900/30 dark:text-accent-400 dark:hover:bg-accent-900/50 rounded-lg font-medium transition-colors"
                                                >
                                                    활성화
                                                </button>
                                            )}
                                        </div>
                                    </div>
                            </div>
                        );
                    })}
                </div>
            )}
            </div>
            
            {/* 우측 상세 패널 */}
            <div className="w-full lg:w-[440px] flex-shrink-0 sticky top-24">
                    {selectedEmployee ? (
                        <div className="glass-card p-6 border-t-4 border-t-primary-500 animate-fade-in shadow-glass-lg">
                            <div className="flex justify-between items-start mb-6">
                                <h3 className="text-lg font-bold text-surface-900 dark:text-surface-100">직원 상세 정보</h3>
                                <div className="flex items-center gap-2">
                                    {selectedEmployee.memberStatus === 'active' && editingId !== selectedEmployee.id && (
                                        <button onClick={() => handleEditEmployee(selectedEmployee.original)} className="text-surface-400 hover:text-primary-600 transition-colors bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg" title="정보 수정">
                                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" />
                                            </svg>
                                        </button>
                                    )}
                                    <button onClick={() => setSelectedEmployeeId(null)} className="text-surface-400 hover:text-surface-600 transition-colors bg-surface-50 hover:bg-surface-100 dark:bg-surface-800 dark:hover:bg-surface-700 p-1.5 rounded-lg" title="닫기">
                                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                        </svg>
                                    </button>
                                </div>
                            </div>

                            <div className="flex flex-col items-center text-center mb-8">
                                <div className={`w-24 h-24 rounded-full flex items-center justify-center text-3xl font-bold mb-4 ${
                                    selectedEmployee.memberStatus === 'disabled' ? 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400' 
                                    : selectedEmployee.memberStatus === 'pending' ? 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400'
                                    : 'bg-primary-100 text-primary-700'
                                }`}>
                                    {(selectedEmployee.name || selectedEmployee.email || '?')[0]?.toUpperCase()}
                                </div>
                                {editingId === selectedEmployee.id ? (
                                    <div className="w-full mt-2 space-y-3 text-left bg-surface-50 dark:bg-surface-800/50 p-4 rounded-xl border border-surface-200 dark:border-surface-700">
                                        <div>
                                            <label className="label text-xs">이름</label>
                                            <input type="text" value={editForm.name} onChange={e => setEditForm({...editForm, name: e.target.value})} className="input w-full py-1.5 text-sm" placeholder="이름" />
                                        </div>
                                        <div>
                                            <label className="label text-xs">권한</label>
                                            <select 
                                                value={editForm.role || 'employee'} 
                                                onChange={e => setEditForm({...editForm, role: e.target.value as import('../../types/user').UserRole})} 
                                                className="input w-full py-1.5 text-sm"
                                                disabled={selectedEmployee.id === selfUid}
                                            >
                                                <option value="employee">직원</option>
                                                <option value="admin">관리자</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="label text-xs">직급</label>
                                            <input type="text" value={editForm.position} onChange={e => setEditForm({...editForm, position: e.target.value})} className="input w-full py-1.5 text-sm" placeholder="직급 (예: 사원, 팀장)" />
                                        </div>
                                        <div>
                                            <label className="label text-xs">제공인력번호</label>
                                            <input type="text" value={editForm.providerId} onChange={e => setEditForm({...editForm, providerId: e.target.value})} className="input w-full py-1.5 text-sm" placeholder="제공인력번호" />
                                        </div>
                                        <div>
                                            <div className="flex items-center justify-between mb-1">
                                                <label className="label text-xs !mb-0">부서명</label>
                                                <button
                                                    type="button"
                                                    onClick={() => setShowDeptModal(true)}
                                                    className="text-[10px] text-primary-600 hover:text-primary-700 dark:text-primary-400 font-medium px-1.5 py-0.5 rounded bg-primary-50 dark:bg-primary-900/30 transition-colors"
                                                >
                                                    + 새 부서
                                                </button>
                                            </div>
                                            <select
                                                value={editForm.department || ''}
                                                onChange={e => setEditForm({ ...editForm, department: e.target.value })}
                                                className="input w-full py-1.5 text-sm"
                                            >
                                                <option value="">소속 없음 / 선택 안 함</option>
                                                {organization?.departments?.map((dept, idx) => (
                                                    <option key={idx} value={dept}>{dept}</option>
                                                ))}
                                                {editForm.department && !organization?.departments?.includes(editForm.department) && (
                                                    <option value={editForm.department}>{editForm.department} (미등록 부서)</option>
                                                )}
                                            </select>
                                        </div>
                                        <div className="flex gap-2 pt-2">
                                            <button onClick={() => setEditingId(null)} className="btn-secondary flex-1 py-1.5 text-sm">취소</button>
                                            <button onClick={() => handleSaveEdit(selectedEmployee.id)} className="btn-primary flex-1 py-1.5 text-sm">저장</button>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <div className="flex items-center justify-center gap-2">
                                            <h4 className="text-xl font-bold text-surface-900 dark:text-surface-100">{selectedEmployee.name || '(이름 없음)'}</h4>
                                        </div>
                                        <div className="flex gap-2 mt-3">
                                            {selectedEmployee.memberStatus === 'active' && (
                                                <span className={`badge ${selectedEmployee.role === 'admin' ? 'badge-primary' : 'badge-neutral'}`}>
                                                    {selectedEmployee.role === 'admin' ? '관리자' : '직원'}
                                                </span>
                                            )}
                                            {selectedEmployee.memberStatus === 'pending' && (
                                                <span className="badge bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">가입 대기</span>
                                            )}
                                            {selectedEmployee.memberStatus === 'disabled' && (
                                                <span className="badge bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400">비활성</span>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>
                            
                            <div className="space-y-4 border-t border-surface-200 dark:border-surface-700 pt-6">
                                {(selectedEmployee.original.position || selectedEmployee.original.department || selectedEmployee.original.providerId) && (
                                    <div className="grid grid-cols-2 gap-4">
                                        {selectedEmployee.original.position && (
                                            <div>
                                                <p className="text-sm font-semibold text-surface-500 dark:text-surface-400 mb-1">직급</p>
                                                <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedEmployee.original.position}</p>
                                            </div>
                                        )}
                                        {selectedEmployee.original.department && (
                                            <div>
                                                <p className="text-sm font-semibold text-surface-500 dark:text-surface-400 mb-1">부서명</p>
                                                <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedEmployee.original.department}</p>
                                            </div>
                                        )}
                                        {selectedEmployee.original.providerId && (
                                            <div>
                                                <p className="text-sm font-semibold text-surface-500 dark:text-surface-400 mb-1">제공인력번호</p>
                                                <p className="text-surface-900 dark:text-surface-100 font-medium">{selectedEmployee.original.providerId}</p>
                                            </div>
                                        )}
                                    </div>
                                )}
                                <div>
                                    <p className="text-sm font-semibold text-surface-500 dark:text-surface-400 mb-1">상태</p>
                                    <p className="text-surface-900 dark:text-surface-100 font-medium flex items-center gap-2">
                                        <span className={`w-2 h-2 rounded-full ${
                                            selectedEmployee.memberStatus === 'active' ? 'bg-green-500'
                                            : selectedEmployee.memberStatus === 'pending' ? 'bg-amber-500'
                                            : 'bg-red-500'
                                        }`}></span>
                                        {selectedEmployee.memberStatus === 'active' ? '현재 활동 중' : selectedEmployee.memberStatus === 'pending' ? '가입 대기 중' : '비활성 상태'}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-sm font-semibold text-surface-500 dark:text-surface-400 mb-1">이메일 계정</p>
                                    <p className="text-surface-900 dark:text-surface-100 font-medium break-all">{selectedEmployee.email}</p>
                                </div>
                                <div>
                                    <p className="text-sm font-semibold text-surface-500 dark:text-surface-400 mb-1">직원 ID</p>
                                    <p className="text-surface-900 dark:text-surface-100 font-mono text-xs bg-surface-50 dark:bg-surface-800 p-2 rounded">{selectedEmployee.id}</p>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="glass-card p-8 flex flex-col items-center justify-center text-center h-[400px] border-dashed border-2 border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-800/30">
                            <div className="w-16 h-16 bg-white dark:bg-surface-800 rounded-full flex items-center justify-center shadow-sm mb-4">
                                <svg className="w-8 h-8 text-surface-300 dark:text-surface-600" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
                                </svg>
                            </div>
                            <p className="text-surface-600 dark:text-surface-300 font-medium text-lg">직원 상세 정보</p>
                            <p className="text-surface-400 dark:text-surface-500 text-sm mt-2">왼쪽 목록에서 직원을 선택하면<br />상세 정보가 표시됩니다</p>
                        </div>
                    )}
                </div>
            </div>
            {/* 부서팀 관리 모달 */}
            {showDeptModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-fade-in">
                    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full max-w-sm overflow-hidden animate-slide-up flex flex-col max-h-[80vh]">
                        <div className="p-6 pb-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                            <h3 className="text-lg font-bold text-gray-900 dark:text-white">부서팀 관리</h3>
                            <button onClick={() => setShowDeptModal(false)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors">
                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                        <div className="p-6 overflow-y-auto flex-1">
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
                                등록된 부서팀 목록입니다. 소속된 직원이 없는 부서만 삭제할 수 있습니다.
                            </p>
                            
                            <div className="space-y-2 mb-6">
                                {(!organization?.departments || organization.departments.length === 0) && (
                                    <p className="text-sm text-center text-gray-400 py-4 bg-gray-50 dark:bg-gray-900/50 rounded-lg border border-dashed border-gray-200 dark:border-gray-700">
                                        등록된 부서가 없습니다.
                                    </p>
                                )}
                                {organization?.departments?.map((dept, idx) => (
                                    <div key={idx} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-900 rounded-lg border border-gray-100 dark:border-gray-800">
                                        {editingDept === dept ? (
                                            <div className="flex items-center gap-2 flex-1 mr-2">
                                                <input 
                                                    type="text" 
                                                    value={editDeptName} 
                                                    onChange={e => setEditDeptName(e.target.value)} 
                                                    className="input text-sm flex-1 py-1 px-2 min-w-0"
                                                    autoFocus
                                                    onKeyDown={async (e) => {
                                                        if (e.key === 'Enter') {
                                                            await handleEditDepartment(dept, editDeptName);
                                                            setEditingDept(null);
                                                        } else if (e.key === 'Escape') {
                                                            setEditingDept(null);
                                                        }
                                                    }}
                                                />
                                                <button 
                                                    onClick={async () => {
                                                        await handleEditDepartment(dept, editDeptName);
                                                        setEditingDept(null);
                                                    }}
                                                    className="text-xs bg-primary-100 text-primary-700 px-2.5 py-1.5 rounded hover:bg-primary-200 dark:bg-primary-900/30 dark:text-primary-400 dark:hover:bg-primary-900/50 transition-colors font-medium"
                                                >저장</button>
                                                <button 
                                                    onClick={() => setEditingDept(null)}
                                                    className="text-xs bg-surface-200 text-surface-700 px-2.5 py-1.5 rounded hover:bg-surface-300 dark:bg-surface-700 dark:text-surface-300 dark:hover:bg-surface-600 transition-colors font-medium"
                                                >취소</button>
                                            </div>
                                        ) : (
                                            <>
                                                <span className="text-sm font-medium text-gray-700 dark:text-gray-200">{dept}</span>
                                                <div className="flex items-center gap-1">
                                                    <button 
                                                        onClick={() => {
                                                            setEditingDept(dept);
                                                            setEditDeptName(dept);
                                                        }}
                                                        className="text-surface-400 hover:text-primary-600 p-1.5 rounded-md hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                                                        title="수정"
                                                    >
                                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" />
                                                        </svg>
                                                    </button>
                                                    <button 
                                                        onClick={() => handleDeleteDepartment(dept)} 
                                                        className="text-red-400 hover:text-red-600 p-1.5 rounded-md hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                                                        title="삭제"
                                                    >
                                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.158 3.21c-3.876-.53-7.8-1.03-11.78-.166" />
                                                        </svg>
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                ))}
                            </div>

                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={newDeptName}
                                    onChange={(e) => setNewDeptName(e.target.value)}
                                    placeholder="새 부서명 입력"
                                    className="input flex-1 text-sm"
                                    onKeyDown={async (e) => {
                                        if (e.key === 'Enter') {
                                            if (!newDeptName.trim()) return;
                                            await handleAddDepartment(newDeptName);
                                            setNewDeptName('');
                                        }
                                    }}
                                />
                                <button
                                    onClick={async () => {
                                        await handleAddDepartment(newDeptName);
                                        setNewDeptName('');
                                    }}
                                    className="btn-primary whitespace-nowrap text-sm px-4 py-2 h-full"
                                    disabled={!newDeptName.trim()}
                                >
                                    추가
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
