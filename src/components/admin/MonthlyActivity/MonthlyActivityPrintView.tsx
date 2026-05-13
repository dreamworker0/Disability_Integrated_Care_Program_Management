import React, { useState } from 'react';
import { format } from 'date-fns';
import { ZoomIn, ZoomOut, Download, Printer, X } from 'lucide-react';
import type { Beneficiary } from '../../../types/beneficiary';
import type { User as AppUser } from '../../../types/user';

interface ReportRow {
  hasIssue?: boolean;
  date?: Date;
  dayStr?: string;
  dayOfWeek?: string;
  provider?: string;
  planText?: string;
  recordText?: string;
  noteText?: string;
  dailyInternal: number;
  dailyExternal: number;
  dailyCoop: number;
  dailyTrans: number;
}

interface Props {
  client: Beneficiary;
  assignedStaff?: AppUser;
  currentMonth: Date;
  reportData: {
    rows: ReportRow[];
    totalPlannedTime: number;
    totalInternalTime: number;
    totalExternalTime: number;
    totalCoopTime: number;
    totalTransTime: number;
    totalActivityTime: number;
    programTime: number;
    reducedHoursReason?: string;
  };
  handlePdfDownload: (ref: React.RefObject<HTMLDivElement | null>) => void;
  handleExcelDownload: () => void;
  onClose: () => void;
  userName?: string;
  organizationName?: string;
  printRef: React.RefObject<HTMLDivElement | null>;
}

export default function MonthlyActivityPrintView({

  client,
  assignedStaff,
  currentMonth,
  reportData,
  handlePdfDownload,
  handleExcelDownload,
  onClose,
  userName,
  organizationName,
  printRef
}: Props) {
  const [zoom, setZoom] = useState(1);
  const { rows, totalPlannedTime, totalInternalTime, totalExternalTime, totalCoopTime, totalTransTime, totalActivityTime, programTime, reducedHoursReason } = reportData;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-surface-900/80 backdrop-blur-sm print:static print:bg-white print:block print:inset-auto">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-white dark:bg-surface-800 border-b border-surface-200 dark:border-surface-700 shadow-sm print:hidden">
        <div className="flex items-center gap-4">
          <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100">행정 문서 미리보기</h2>
          <div className="flex items-center gap-1 bg-surface-100 dark:bg-surface-900 rounded-lg p-1 border border-surface-200 dark:border-surface-700">
            <button onClick={() => setZoom(z => Math.max(0.5, z - 0.1))} className="p-1 hover:bg-white dark:hover:bg-surface-800 rounded shadow-sm text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100"><ZoomOut className="w-4 h-4" /></button>
            <span className="text-sm font-medium w-12 text-center select-none text-surface-700 dark:text-surface-300">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom(z => Math.min(2, z + 0.1))} className="p-1 hover:bg-white dark:hover:bg-surface-800 rounded shadow-sm text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100"><ZoomIn className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button 
            onClick={handleExcelDownload} 
            className="btn bg-surface-100 hover:bg-surface-200 text-surface-700 dark:bg-surface-700 dark:hover:bg-surface-600 dark:text-surface-100 font-bold py-2 flex items-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Excel 다운로드</span>
          </button>
          <button 
            onClick={() => handlePdfDownload(printRef)} 
            className="btn bg-primary-600 hover:bg-primary-700 text-white font-bold py-2 flex items-center gap-2 transition-colors shadow-sm"
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">PDF 다운로드</span>
          </button>
          <button 
            onClick={handlePrint} 
            className="btn bg-surface-700 hover:bg-surface-800 text-white font-bold py-2 flex items-center gap-2 transition-colors shadow-sm"
          >
            <Printer className="w-4 h-4" />
            <span className="hidden sm:inline">인쇄</span>
          </button>
          <div className="w-px h-6 bg-surface-300 dark:bg-surface-600 mx-1"></div>
          <button 
            onClick={onClose} 
            className="p-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 rounded-full text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-100 transition-colors"
            title="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-auto p-4 sm:p-8 flex justify-center items-start print:p-0 print:overflow-visible relative" onClick={onClose}>
        <div 
          id="print-zoom-container"
          style={{ transform: `scale(${zoom})`, transformOrigin: 'top center', transition: 'transform 0.2s ease-out' }}
          className="bg-white shadow-2xl print:shadow-none print:transform-none origin-top print:m-0 my-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bg-white p-10 overflow-hidden print:p-0 print:border-none print:overflow-visible">
            <style type="text/css" media="print">
              {`
                @page { size: A4 portrait; margin: 10mm; }
                #print-zoom-container { transform: none !important; margin: 0 !important; }
                * { -webkit-print-color-adjust: exact !important; color-adjust: exact !important; print-color-adjust: exact !important; }
              `}
            </style>
            {/* A4 용지 비율에 맞춘 컨테이너 (세로) */}
            <div ref={printRef} className="min-w-[794px] max-w-[794px] mx-auto bg-white text-black text-[11px] print:w-full print:max-w-none print:min-w-0 font-sans print-doc" style={{ fontFamily: '"Malgun Gothic", "Dotum", sans-serif' }}>
              <style type="text/css">
                {`
                  .print-doc table, .print-doc th, .print-doc td { border-color: #666666 !important; }
                `}
              </style>
              
              <h1 className="text-center text-xl font-bold mb-4 tracking-tight">주간활동서비스 월별 활동계획 및 기록지({format(currentMonth, 'yyyy년 MM월')})</h1>
              
              <table className="w-full border-collapse border text-center mb-2">
                <colgroup>
                  <col className="w-[12%]" />
                  <col className="w-[19%]" />
                  <col className="w-[11%]" />
                  <col className="w-[11%]" />
                  <col className="w-[23%]" />
                  <col className="w-[12%]" />
                  <col className="w-[12%]" />
                </colgroup>
                <tbody>
                  <tr className="h-8">
                    <th className="border border-black bg-gray-100 font-semibold">작성자</th>
                    <td className="border border-black">{userName || ''}</td>
                    <th className="border border-black bg-gray-100 font-semibold">작성일자</th>
                    <td className="border border-black">{format(new Date(), 'yyyy-MM-dd')}</td>
                    <td className="border border-black bg-gray-100" colSpan={3}>{format(currentMonth, 'yyyy-MM')}</td>
                  </tr>
                  <tr className="h-8">
                    <th className="border border-black bg-gray-100 font-semibold">수급자(성명)</th>
                    <td className="border border-black">{client.name}</td>
                    <th className="border border-black bg-gray-100 font-semibold">담당 제공인력</th>
                    <td className="border border-black" colSpan={4}>{assignedStaff?.name || ''}</td>
                  </tr>
                  <tr className="h-8">
                    <th className="border border-black bg-gray-100 font-semibold" rowSpan={2}>수급시간</th>
                    <td className="border border-black" rowSpan={2}>
                      <div className="flex flex-col items-center text-[10px] gap-0.5">
                        <div>
                          {client.allottedHours === 132 ? '■' : '□'} 월 132시간
                        </div>
                        <div>
                          {client.allottedHours === 176 ? '■' : '□'} 월 176시간
                        </div>
                      </div>
                    </td>
                    <th className="border border-black bg-orange-100 font-bold" colSpan={2}>총 활동시간</th>
                    <td className="border border-black text-left pl-2">자체 내부 프로그램 이용시간</td>
                    <td className="border border-black font-bold">{totalInternalTime.toFixed(1)}</td>
                    <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalInternalTime / totalActivityTime) * 100) : 0}%</td>
                  </tr>
                  <tr className="h-8">
                    <td className="border border-black bg-orange-50 font-bold" colSpan={2}>{totalActivityTime.toFixed(1)}</td>
                    <td className="border border-black text-left pl-2">자체 외부 프로그램 이용시간</td>
                    <td className="border border-black font-bold">{totalExternalTime.toFixed(1)}</td>
                    <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalExternalTime / totalActivityTime) * 100) : 0}%</td>
                  </tr>
                  <tr className="h-8">
                    <th className="border border-black bg-gray-100 font-semibold">총 계획시간</th>
                    <td className="border border-black font-bold">월 ( {Number.isInteger(totalPlannedTime) ? totalPlannedTime : totalPlannedTime.toFixed(1)} ) 시간</td>
                    <th className="border border-black bg-orange-100 font-semibold">프로그램 시간</th>
                    <th className="border border-black bg-orange-100 font-semibold">송영시간</th>
                    <td className="border border-black text-left pl-2">협력기관 이용시간</td>
                    <td className="border border-black font-bold bg-gray-50">{totalCoopTime.toFixed(1)}</td>
                    <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalCoopTime / totalActivityTime) * 100) : 0}%</td>
                  </tr>
                  <tr className="h-8">
                    <th className="border border-black bg-gray-100 font-semibold text-[10px]">계획시간 축소 사유</th>
                    <td className="border border-black whitespace-pre-wrap px-1 text-left">{reducedHoursReason || ''}</td>
                    <td className="border border-black bg-orange-50 font-bold">{programTime.toFixed(1)}</td>
                    <td className="border border-black bg-orange-50 font-bold">{totalTransTime.toFixed(1)}</td>
                    <td className="border border-black text-left pl-2">송영서비스 이용시간</td>
                    <td className="border border-black font-bold">{totalTransTime.toFixed(1)}</td>
                    <td className="border border-black bg-gray-200 font-bold">{totalActivityTime > 0 ? Math.round((totalTransTime / totalActivityTime) * 100) : 0}%</td>
                  </tr>
                </tbody>
              </table>

              <table className="w-full border-collapse border text-center text-[10px] leading-relaxed">
                <colgroup>
                  <col className="w-[3%]" />
                  <col className="w-[3%]" />
                  <col className="w-[7%]" />
                  <col className="w-[22%]" />
                  <col className="w-[22%]" />
                  <col className="w-[23%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                </colgroup>
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border border-black py-1">날짜</th>
                    <th className="border border-black py-1">요일</th>
                    <th className="border border-black py-1">서비스<br/>제공자</th>
                    <th className="border border-black py-1">활동계획</th>
                    <th className="border border-black py-1">활동기록</th>
                    <th className="border border-black py-1">개별 특이사항</th>
                    <th className="border border-black py-1">내부</th>
                    <th className="border border-black py-1">외부</th>
                    <th className="border border-black py-1">협력</th>
                    <th className="border border-black py-1">송영</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r: ReportRow, i: number) => {
                    return (
                    <tr key={i} className={`min-h-[28px] ${r.hasIssue ? 'bg-[#ffebee]' : ''}`}>
                      <td className="border border-black py-1 align-middle">{r.dayStr}</td>
                      <td className="border border-black py-1 align-middle">{r.dayOfWeek}</td>
                      <td className="border border-black py-1 align-middle">{r.provider}</td>
                      <td className="border border-black text-left px-1.5 py-1 whitespace-pre-line align-middle">{r.planText}</td>
                      <td className="border border-black text-left px-1.5 py-1 whitespace-pre-line align-middle">{r.recordText}</td>
                      <td className="border border-black text-left px-1.5 py-1 whitespace-pre-line align-middle">{r.noteText}</td>
                      <td className="border border-black py-1 align-middle">{r.dailyInternal > 0 ? r.dailyInternal.toFixed(1) : '0.0'}</td>
                      <td className="border border-black py-1 align-middle">{r.dailyExternal > 0 ? r.dailyExternal.toFixed(1) : '0.0'}</td>
                      <td className="border border-black py-1 align-middle">{r.dailyCoop > 0 ? r.dailyCoop.toFixed(1) : '0.0'}</td>
                      <td className="border border-black py-1 align-middle">{r.dailyTrans > 0 ? r.dailyTrans.toFixed(1) : '0.0'}</td>
                    </tr>
                    );
                  })}
                  <tr className="bg-gray-100 h-6">
                    <td className="border border-black font-bold text-center" colSpan={6}>합계</td>
                    <td className="border border-black font-bold">{totalInternalTime > 0 ? totalInternalTime.toFixed(1) : '0.0'}</td>
                    <td className="border border-black font-bold">{totalExternalTime > 0 ? totalExternalTime.toFixed(1) : '0.0'}</td>
                    <td className="border border-black font-bold">{totalCoopTime > 0 ? totalCoopTime.toFixed(1) : '0.0'}</td>
                    <td className="border border-black font-bold">{totalTransTime > 0 ? totalTransTime.toFixed(1) : '0.0'}</td>
                  </tr>
                </tbody>
              </table>

              <div className="mt-2 text-xs">
                <p>※ 협력기관 이용 프로그램은 구분이 가능하도록 (협)표시 및 협력기관명을 표기해야 합니다.</p>
                <p className="mt-1">(기관명)은 상기 기록지의 내용대로 서비스를 제공하였음을 확인합니다.</p>
                
                <div className="flex justify-end items-end mt-4 pr-10">
                  <div className="text-right">
                    <div className="mb-2">{organizationName || '경기도지적발달장애인복지협회 파주시지부(파주시 발달장애인 주간활동센터)'} (인)</div>
                    <div>{client?.name} (인)</div>
                  </div>
                </div>
                <div className="text-right mt-2 text-[9px] text-gray-500">
                  210mm × 297mm[백상지 80g/㎡(재활용품)]
                </div>
              </div>

            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
