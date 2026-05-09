/**
 * 대시보드 통계 계산용 유틸리티 함수 모음
 */

export function computeDistance(data: any): number {
    if (data.distance != null && data.distance > 0) return data.distance;
    const start = parseFloat(data.startKm ?? "0") || 0;
    const end = parseFloat(data.endKm ?? "0") || 0;
    return end > start ? end - start : 0;
}

export function computeDuration(startTime: unknown, endTime: unknown): number {
    if (!startTime || !endTime || typeof startTime !== "string" || typeof endTime !== "string") return 0;
    const [sh, sm] = startTime.split(":").map(Number);
    const [eh, em] = endTime.split(":").map(Number);
    if (isNaN(sh) || isNaN(sm) || isNaN(eh) || isNaN(em)) return 0;
    let dur = (eh * 60 + em) - (sh * 60 + sm);
    if (dur <= 0) dur += 1440;
    if (dur <= 0 || dur >= 1440) return 0;
    return dur;
}

export function toDate(ts: unknown): Date | null {
    if (!ts) return null;
    if (typeof (ts as { toDate?: unknown }).toDate === "function") {
        return (ts as { toDate: () => Date }).toDate();
    }
    if (ts instanceof Date) return ts;
    const d = new Date(ts as string | number);
    return isNaN(d.getTime()) ? null : d;
}

export const FUEL_LABELS: Record<string, string> = { gasoline: "휘발유", diesel: "경유", lpg: "LPG", electric: "전기차", hydrogen: "수소차" };
export const FUEL_COLORS: Record<string, string> = { gasoline: "#f59e0b", diesel: "#6366f1", lpg: "#14b8a6", electric: "#3b82f6", hydrogen: "#8b5cf6" };
export const VT_LABELS: Record<string, string> = { compact: "경형", sedan: "승용", van: "승합", truck: "트럭", bus: "버스" };
export const VT_COLORS: Record<string, string> = { compact: "#f59e0b", sedan: "#3b82f6", van: "#8b5cf6", truck: "#ef4444", bus: "#14b8a6" };
