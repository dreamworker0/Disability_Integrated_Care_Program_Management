import { useMyRecords } from '../../hooks/useMyRecords';
import MyStatsSummary from './MyStatsSummary';
import { Clock, User } from 'lucide-react';

export default function MyRecords() {
    const { thisMonthRecords, lastMonthRecords, isLoading } = useMyRecords();

    return (
        <div className="max-w-lg mx-auto animate-fade-in pb-20">
            <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-5">내 활동기록</h1>
            
            {isLoading ? (
                <div className="text-center py-10">
                    <p className="text-surface-500">데이터를 불러오는 중입니다...</p>
                </div>
            ) : (
                <>
                    <MyStatsSummary 
                        thisMonthRecords={thisMonthRecords} 
                        lastMonthRecords={lastMonthRecords} 
                    />

                    <h2 className="text-xs font-semibold text-surface-500 dark:text-surface-400 mt-6 mb-3">
                        이번 달 작성한 활동 일지
                    </h2>

                    <div className="space-y-3">
                        {thisMonthRecords.length === 0 ? (
                            <div className="glass-card p-10 text-center">
                                <div className="text-5xl mb-4">🗒️</div>
                                <p className="text-surface-600 dark:text-surface-400 font-medium">활동 기록이 없습니다.</p>
                                <p className="text-sm text-surface-400 mt-2">대시보드에서 오늘의 활동 일지를 작성해보세요.</p>
                            </div>
                        ) : (
                            thisMonthRecords.map(record => (
                                <div key={record.id} className="glass-card p-4">
                                    <div className="flex justify-between items-start mb-2">
                                        <div className="flex items-center space-x-2">
                                            <span className="px-2 py-1 bg-primary-100 dark:bg-primary-900 text-primary-700 dark:text-primary-300 rounded text-xs font-medium">
                                                {record.programCategory}
                                            </span>
                                            <span className="text-sm font-medium text-surface-900 dark:text-surface-100">
                                                {record.date}
                                            </span>
                                        </div>
                                        {record.paymentApproved && (
                                            <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded text-[10px] font-bold">
                                                승인됨
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center space-x-4 text-sm text-surface-600 dark:text-surface-400 mb-2">
                                        <div className="flex items-center">
                                            <User size={14} className="mr-1" />
                                            {record.beneficiaryName}
                                        </div>
                                        <div className="flex items-center">
                                            <Clock size={14} className="mr-1" />
                                            {record.startTime} ~ {record.endTime}
                                        </div>
                                    </div>
                                    <div className="text-sm text-surface-700 dark:text-surface-300 bg-surface-50 dark:bg-surface-800 p-2 rounded">
                                        <span className="font-semibold text-xs text-surface-500 block mb-1">제공 내용</span>
                                        {record.supportContent}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
