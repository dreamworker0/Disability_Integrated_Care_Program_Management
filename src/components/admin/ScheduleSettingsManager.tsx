/**
 * ScheduleSettingsManager — 기관 일정 설정 이력 관리 UI
 * 활동계획 기본 설정(주말/공휴일 제외) 이력을 추가/수정/삭제합니다.
 */
import { useState } from 'react';
import useScheduleSettings from '../../hooks/useScheduleSettings';
import type { ScheduleSetting, ScheduleSettingFormData } from '../../types/scheduleSetting';

const EMPTY_FORM: ScheduleSettingFormData = {
    effectiveFrom: '',
    excludeWeekends: true,
    excludeHolidays: true,
};

/** YYYY-MM → YYYY년 MM월 */
function formatYearMonth(ym: string): string {
    const [year, month] = ym.split('-');
    return `${year}년 ${Number(month)}월`;
}

/** 현재 월 기준으로 해당 설정이 "현재 적용 중"인지 확인 */
function isCurrentlyActive(setting: ScheduleSetting, allSettings: ScheduleSetting[]): boolean {
    const now = new Date();
    const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const applicable = allSettings
        .filter(s => s.effectiveFrom <= currentYM)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
    return applicable[0]?.id === setting.id;
}

/** 설정 배지 표시 */
function SettingBadges({ setting }: { setting: ScheduleSetting }) {
    return (
        <div className="flex items-center gap-2 flex-wrap">
            <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
                setting.excludeWeekends
                    ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300'
                    : 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
            }`}>
                {setting.excludeWeekends ? '주말 제외' : '주말 포함'}
            </span>
            <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
                setting.excludeHolidays
                    ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300'
                    : 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
            }`}>
                {setting.excludeHolidays ? '공휴일 제외' : '공휴일 포함'}
            </span>
        </div>
    );
}

/** 설정 폼 (추가 / 수정 공통) */
function SettingForm({
    initial,
    onSubmit,
    onCancel,
    saving,
    submitLabel,
}: {
    initial: ScheduleSettingFormData;
    onSubmit: (data: ScheduleSettingFormData) => Promise<boolean>;
    onCancel: () => void;
    saving: boolean;
    submitLabel: string;
}) {
    const [form, setForm] = useState<ScheduleSettingFormData>(initial);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!form.effectiveFrom) return;
        const ok = await onSubmit(form);
        if (ok) onCancel();
    };

    // 현재 월 이후만 선택 가능하도록 min 값 설정 (수정 모드에서는 제한 없음)
    const isEditMode = initial.effectiveFrom !== '';

    return (
        <form onSubmit={handleSubmit} className="space-y-4 p-4 bg-surface-50 dark:bg-surface-800/60 rounded-xl border border-surface-200 dark:border-surface-700">
            <div>
                <label className="label">적용 시작 월</label>
                <input
                    type="month"
                    value={form.effectiveFrom}
                    onChange={e => setForm(prev => ({ ...prev, effectiveFrom: e.target.value }))}
                    className="input"
                    required
                    max={isEditMode ? undefined : undefined}
                />
                <p className="text-xs text-surface-400 mt-1">선택한 달부터 이 설정이 적용됩니다.</p>
            </div>
            <div>
                <label className="label mb-2">적용 설정</label>
                <div className="flex items-center gap-6">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={form.excludeWeekends}
                            onChange={e => setForm(prev => ({ ...prev, excludeWeekends: e.target.checked }))}
                            className="rounded border-surface-300 text-primary-600 focus:ring-primary-500 w-4 h-4"
                        />
                        <span className="text-sm font-medium text-surface-700 dark:text-surface-300">주말 제외</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={form.excludeHolidays}
                            onChange={e => setForm(prev => ({ ...prev, excludeHolidays: e.target.checked }))}
                            className="rounded border-surface-300 text-primary-600 focus:ring-primary-500 w-4 h-4"
                        />
                        <span className="text-sm font-medium text-surface-700 dark:text-surface-300">공휴일 제외</span>
                    </label>
                </div>
            </div>
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className="btn btn-ghost btn-sm">취소</button>
                <button type="submit" disabled={saving || !form.effectiveFrom} className="btn btn-primary btn-sm">
                    {saving ? <><div className="w-4 h-4 spinner" />저장 중...</> : submitLabel}
                </button>
            </div>
        </form>
    );
}

export default function ScheduleSettingsManager() {
    const { settings, loading, saving, handleAdd, handleUpdate, handleDelete } = useScheduleSettings();
    const [showAddForm, setShowAddForm] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);

    if (loading) {
        return (
            <div className="glass-card p-6 mb-6">
                <div className="flex items-center gap-2 text-surface-400 text-sm">
                    <div className="w-4 h-4 spinner" />
                    <span>설정 이력 불러오는 중...</span>
                </div>
            </div>
        );
    }

    return (
        <div className="glass-card p-6 mb-6">
            {/* 헤더 */}
            <div className="flex items-center justify-between mb-1">
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">활동계획 기본 설정</h2>
                {!showAddForm && (
                    <button
                        type="button"
                        onClick={() => setShowAddForm(true)}
                        className="btn btn-primary btn-sm flex items-center gap-1.5"
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                        </svg>
                        새 설정 추가
                    </button>
                )}
            </div>
            <p className="text-xs text-surface-400 mb-4">
                활동계획 일괄 생성 시 적용될 주말·공휴일 제외 설정의 이력입니다. 월 단위로 관리됩니다.
            </p>

            {/* 추가 폼 */}
            {showAddForm && (
                <div className="mb-4">
                    <SettingForm
                        initial={EMPTY_FORM}
                        onSubmit={handleAdd}
                        onCancel={() => setShowAddForm(false)}
                        saving={saving}
                        submitLabel="추가"
                    />
                </div>
            )}

            {/* 이력 목록 */}
            {settings.length === 0 ? (
                <div className="text-center py-8 text-surface-400 text-sm">
                    <svg className="w-10 h-10 mx-auto mb-2 opacity-40" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />
                    </svg>
                    <p className="font-medium text-surface-500 dark:text-surface-400">설정 이력이 없습니다.</p>
                    <p className="text-xs mt-1 mb-3">설정 이력이 없으면 기본값이 적용됩니다.</p>
                    <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-surface-100 dark:bg-surface-800 text-xs text-surface-500 dark:text-surface-400 mb-3">
                        <span className="font-medium">기본값:</span>
                        <span className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 font-medium">주말 제외</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 font-medium">공휴일 제외</span>
                    </div>
                    <p className="text-xs text-surface-400">위의 "새 설정 추가"를 눌러 이력을 등록하세요.</p>
                </div>

            ) : (
                <div className="space-y-2">
                    {settings.map((setting, idx) => {
                        const active = isCurrentlyActive(setting, settings);
                        const nextSetting = settings[idx - 1]; // 내림차순이므로 idx-1이 더 최신
                        const isEditing = editingId === setting.id;

                        // 표시용 기간: effectiveFrom ~ 다음 설정의 전달 or 현재
                        const endLabel = nextSetting
                            ? `${formatYearMonth(nextSetting.effectiveFrom)} 이전`
                            : '현재';

                        return (
                            <div key={setting.id}>
                                {isEditing ? (
                                    <SettingForm
                                        initial={{
                                            effectiveFrom: setting.effectiveFrom,
                                            excludeWeekends: setting.excludeWeekends,
                                            excludeHolidays: setting.excludeHolidays,
                                        }}
                                        onSubmit={async (data) => handleUpdate(setting.id, data)}
                                        onCancel={() => setEditingId(null)}
                                        saving={saving}
                                        submitLabel="수정 저장"
                                    />
                                ) : (
                                    <div className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
                                        active
                                            ? 'bg-primary-50 dark:bg-primary-900/20 border-primary-200 dark:border-primary-700'
                                            : 'bg-surface-50 dark:bg-surface-800/50 border-surface-200 dark:border-surface-700'
                                    }`}>
                                        {/* 좌측 정보 */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 mb-1.5">
                                                <span className="text-sm font-semibold text-surface-900 dark:text-surface-100">
                                                    {formatYearMonth(setting.effectiveFrom)}
                                                </span>
                                                <span className="text-xs text-surface-400">~</span>
                                                <span className="text-xs text-surface-500 dark:text-surface-400">
                                                    {endLabel}
                                                </span>
                                                {active && (
                                                    <span className="text-xs font-medium text-primary-600 dark:text-primary-400 bg-primary-100 dark:bg-primary-900/40 px-2 py-0.5 rounded-full">
                                                        현재 적용 중
                                                    </span>
                                                )}
                                            </div>
                                            <SettingBadges setting={setting} />
                                        </div>

                                        {/* 우측 버튼 */}
                                        <div className="flex items-center gap-1.5 flex-shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => setEditingId(setting.id)}
                                                className="p-1.5 rounded-lg text-surface-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/30 transition-colors"
                                                title="수정"
                                            >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" />
                                                </svg>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(setting.id)}
                                                className="p-1.5 rounded-lg text-surface-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                                                title="삭제"
                                            >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                                                </svg>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
