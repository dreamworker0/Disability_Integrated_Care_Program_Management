import { format } from 'date-fns';
import toast from 'react-hot-toast';
import type { Beneficiary } from '../../types/beneficiary';
import type { User as AppUser } from '../../types/user';

interface DownloadParams {
  currentMonth: Date;
  selectedClient: string;
  client?: Beneficiary;
  assignedStaff?: AppUser;
  reportData: any;
}

export function useMonthlyDownloads({ currentMonth, selectedClient, client }: DownloadParams) {
  
  const handlePdfDownload = async (printRef: React.RefObject<HTMLDivElement | null>) => {
    if (!selectedClient || !printRef.current || !client) {
      toast.error('이용자를 먼저 선택해주세요.');
      return;
    }
    
    const zoomContainer = document.getElementById('print-zoom-container');
    const originalTransform = zoomContainer?.style.transform;
    if (zoomContainer) {
      zoomContainer.style.transform = 'none';
    }

    const element = printRef.current;
    
    const opt = {
      margin:       10,
      filename:     `월별활동기록지_${client.name}_${format(currentMonth, 'yyyy-MM')}.pdf`,
      image:        { type: 'jpeg' as const, quality: 1 },
      html2canvas:  { 
        scale: 2, 
        useCORS: true,
        windowWidth: 794,
        width: 794
      },
      jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' as const }
    };

    try {
      toast.loading('PDF를 생성하고 있습니다. 잠시만 기다려주세요...', { id: 'pdf-toast' });
      const html2pdf = (await import('html2pdf.js')).default;
      await html2pdf().set(opt).from(element).save();
      toast.success('PDF 파일이 성공적으로 다운로드되었습니다.', { id: 'pdf-toast' });
    } catch {
      toast.error('PDF 생성에 실패했습니다.', { id: 'pdf-toast' });
    } finally {
      if (zoomContainer && originalTransform) {
        zoomContainer.style.transform = originalTransform;
      }
    }
  };

  return { handlePdfDownload };
}
