const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

const priceFormat = new Intl.NumberFormat('ko-KR');

/** 소수 첫째 자리로 반올림하고 `.0`은 뺀다(1 → "1", 1.46 → "1.5"). */
function oneDecimal(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** 밀리코어를 vCPU로 보인다(500 → "0.5 vCPU", 2000 → "2 vCPU"). 소수는 필요한 만큼만. */
export function formatCpu(millicores: number): string {
  return `${millicores / 1000} vCPU`;
}

/** 바이트를 1 GiB 이상이면 GiB, 아니면 MiB로 보인다("512 MiB", "1.5 GiB"). */
export function formatBytes(bytes: number): string {
  return bytes >= GIB
    ? `${oneDecimal(bytes / GIB)} GiB`
    : `${oneDecimal(bytes / MIB)} MiB`;
}

/** 시간당 단가(정수 원)를 천 단위 쉼표와 함께 보인다(1200 → "시간당 1,200원"). */
export function formatPricePerHour(price: number): string {
  return `시간당 ${priceFormat.format(price)}원`;
}
