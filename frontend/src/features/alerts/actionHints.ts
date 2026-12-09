import type { Locale } from '@/i18n';
import type { AlertResponse, RoomType } from '@/types/api';

function resolveHintDomain(alert: AlertResponse): string {
  const metric = (alert.metricType ?? '').toUpperCase();
  const type = (alert.type ?? '').toUpperCase();
  const msg = (alert.message ?? '').toLowerCase();

  if (
    metric.includes('NOISE') ||
    type === 'NOISE_EXCEEDED' ||
    msg.includes('ồn') ||
    msg.includes('noise')
  ) {
    return 'NOISE';
  }
  if (metric === 'HUMIDITY_HIGH' || ((metric.includes('HUM') || msg.includes('độ ẩm') || msg.includes('humidity')) && (msg.includes('cao') || msg.includes('high') || msg.includes('vượt') || msg.includes('above')))) {
    return 'HUMIDITY_HIGH';
  }
  if (metric === 'HUMIDITY_LOW' || ((metric.includes('HUM') || msg.includes('độ ẩm') || msg.includes('humidity')) && (msg.includes('thấp') || msg.includes('low') || msg.includes('dưới') || msg.includes('below')))) {
    return 'HUMIDITY_LOW';
  }
  if (metric.includes('HUM') || msg.includes('độ ẩm') || msg.includes('humidity')) {
    return 'HUMIDITY_HIGH';
  }
  if (metric.includes('TEMP') || msg.includes('nhiệt') || msg.includes('temp')) {
    return 'TEMPERATURE';
  }
  if (metric.includes('CO2') || msg.includes('co2')) {
    return 'CO2';
  }
  if (
    metric.includes('PM') ||
    type === 'AIR_UNHEALTHY' ||
    msg.includes('pm2.5') ||
    msg.includes('bụi')
  ) {
    return 'AIR_QUALITY';
  }
  if (type === 'DEVICE_OFFLINE' || msg.includes('offline') || msg.includes('mất kết nối')) {
    return 'DEVICE_OFFLINE';
  }
  if (type === 'SENSOR_MALFUNCTION' || msg.includes('lỗi cảm biến') || msg.includes('malfunction')) {
    return 'SENSOR_MALFUNCTION';
  }
  return 'DEFAULT';
}

export function resolveAlertActionHint(
  alert: AlertResponse,
  roomType?: RoomType | null,
  locale: Locale = 'vi'
): string {
  const domain = resolveHintDomain(alert);
  const isStorage = roomType === 'BOOK_STORAGE';
  const isStudy = roomType === 'STUDY_ROOM';

  if (locale === 'en') {
    switch (domain) {
      case 'NOISE':
        return isStudy
          ? 'Verify room via floorplan and remind study group to lower voice volume.'
          : 'Inspect noise source on floorplan and coordinate quiet enforcement on site.';
      case 'HUMIDITY_HIGH':
        return isStorage
          ? 'Turn on dehumidifier / dry-mode HVAC immediately to protect rare books from mold.'
          : 'Switch AC to dry mode or enable dehumidifier and check window seals.';
      case 'HUMIDITY_LOW':
        return isStorage
          ? 'Reduce over-dehumidification and inspect archive HVAC humidity setpoint.'
          : 'Check HVAC humidity setpoint and reduce overly dry airflow.';
      case 'TEMPERATURE':
        return isStorage
          ? 'Lower HVAC cooling setpoint immediately and verify storage airflow.'
          : 'Check AC setpoint, close west-facing blinds, or open cool air supply.';
      case 'CO2':
        return 'Increase fresh-air ventilation or open intake dampers to lower CO2 buildup.';
      case 'AIR_QUALITY':
        return 'Enable air purifiers, switch ventilation to recirculation filter, and check doors.';
      case 'DEVICE_OFFLINE':
        return 'Check power/USB supply and Wi-Fi AP coverage near the node, then power-cycle.';
      case 'SENSOR_MALFUNCTION':
        return 'Inspect sensor I2C/UART wiring, clean intake vent, or swap faulty sensor module.';
      default:
        return 'Review room metrics on the floorplan and assign staff to inspect on site.';
    }
  }

  switch (domain) {
    case 'NOISE':
      return isStudy
        ? 'Kiểm tra sơ đồ tầng và nhắc nhóm đọc giữ yên tĩnh tại khu vực này.'
        : 'Xác định nguồn ồn trên sơ đồ và cử thủ thư nhắc nhở trật tự tại chỗ.';
    case 'HUMIDITY_HIGH':
      return isStorage
        ? 'Bật máy hút ẩm / chế độ Dry ngay để tránh ẩm mốc tài liệu lưu trữ.'
        : 'Chuyển điều hòa sang chế độ hút ẩm (Dry) và kiểm tra khe cửa hở.';
    case 'HUMIDITY_LOW':
      return isStorage
        ? 'Giảm hút ẩm quá mức và kiểm tra ngưỡng cấp ẩm kho sách.'
        : 'Điều chỉnh giảm công suất hút ẩm điều hòa để tránh khô không khí.';
    case 'TEMPERATURE':
      return isStorage
        ? 'Hạ nhiệt độ điều hòa kho ngay và kiểm tra luồng gió làm mát.'
        : 'Kiểm tra cài đặt điều hòa, kéo rèm nắng hoặc tăng lưu lượng gió mát.';
    case 'CO2':
      return 'Mở thông gió cấp khí tươi hoặc giảm mật độ ngồi để hạ nồng độ CO2.';
    case 'AIR_QUALITY':
      return 'Bật máy lọc không khí, tăng thông gió tuần hoàn lọc bụi và đóng cửa hướng ngoài.';
    case 'DEVICE_OFFLINE':
      return 'Kiểm tra nguồn cấp USB/adapter và sóng Wi-Fi tại nút rồi khởi động lại mạch.';
    case 'SENSOR_MALFUNCTION':
      return 'Kiểm tra chân cắm I2C/UART, vệ sinh khe cảm biến hoặc thay module đo lỗi.';
    default:
      return 'Mở sơ đồ tầng xem ngữ cảnh phòng và nhận xử lý kiểm tra trực tiếp.';
  }
}
