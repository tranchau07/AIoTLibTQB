import type { HeatmapLayerMetric } from '@/config/thresholds';
import type { AlertSeverity, AlertWorkflowStatus, RoomType } from '@/types/api';
import type { Locale } from './types';

export interface FloorplanUiMessages {
  title: string;
  subtitle: string;
  breadcrumbAriaLabel: string;
  floorPrefix: string;
  floorOption: (n: number) => string;
  roomsCountLabel: (n: number) => string;
  floorsAllGroupAriaLabel: string;
  metricGroupAriaLabel: string;
  metricShortLabels: Record<HeatmapLayerMetric, string>;
  metricFullLabels: Record<HeatmapLayerMetric, string>;
  metricUnits: Record<HeatmapLayerMetric, string>;
  metricNormalRanges: Record<HeatmapLayerMetric, string>;
  metricAttentionRanges: Record<HeatmapLayerMetric, string>;
  metricCriticalRanges: Record<HeatmapLayerMetric, string>;
  summary: {
    sectionAriaLabel: string;
    filterGroupAriaLabel: string;
    openAlerts: string;
    overdue: string;
    good: string;
    attention: string;
    poor: string;
    allFilter: string;
    lastUpdated: string;
    realtimeOnline: string;
    realtimeFallback: string;
    noOpenAlerts: string;
    severityLabels: Record<AlertSeverity, string>;
  };
  controls: {
    zoomIn: string;
    zoomOut: string;
    fitFloor: string;
    fitRoom: string;
    resetView: string;
    fullscreenEnter: string;
    fullscreenExit: string;
    minimapTitle: string;
    cadToggle: string;
    cadToggleTitle: string;
    onlyExceedingThreshold: string;
    onlyExceedingThresholdTitle: string;
    reliabilityLayer: string;
    reliabilityLayerTitle: string;
    furnitureLayer: string;
    exportPng: string;
    exportPdf: string;
    copyDeepLink: string;
    deepLinkCopied: string;
    northLabel: string;
    scaleLabel: string;
    zoomToolbarAriaLabel: string;
    drawerOpen: string;
    drawerClose: string;
    viewRoomDetail: string;
    editRoomPolygon: string;
    compare1hDelta: string;
    toolbarCollapse: string;
    toolbarExpand: string;
    toolbarLabel: string;
  };
  legend: {
    titlePrefix: string;
    scaleLabel: string;
    unitLabel: string;
    comfortGood: string;
    comfortModerate: string;
    comfortPoor: string;
    noData: string;
    monochromeRangeLabel: string;
    statusNormal: string;
    statusAttention: string;
    statusCritical: string;
    ariaLabel: string;
    collapse: string;
    expand: string;
    collapsedLabel: string;
  };
  tree: {
    ariaLabel: string;
    title: string;
    searchPlaceholder: string;
    onlyAlerts: string;
    empty: string;
    collapsePanel: string;
    collapseShort: string;
    expandPanel: string;
    floorPrefix: string;
    allFloorSummary: string;
    roomsCount: (n: number) => string;
    openAlertCount: (n: number) => string;
    pointsSuffix: string;
  };
  popover: {
    scoreUnit: string;
    trendTitle: string;
    staleLabel: string;
    handleAndInspect: string;
    openRoomDetail: string;
    noDataValue: string;
    subMetrics: {
      comfortScore: string;
      noiseAvg: string;
      temperature: string;
      humidity: string;
      lux: string;
      co2: string;
      pm2_5: string;
      wifiRssi: string;
    };
  };
  reliability: {
    sectionTitle: string;
    MEASURED: { badge: string; quality: string; tooltip: string };
    INTERPOLATED: { badge: string; quality: string; tooltip: string };
    BLINDSPOT: { badge: string; quality: string; tooltip: string };
    BLINDSPOT_OFFLINE: { badge: string; quality: string; tooltip: string };
    REFERENCE_PRESET: { badge: string; quality: string; tooltip: string };
    STALE: { badge: string; quality: string; tooltip: string };
  };
  alerts: {
    panelTitle: string;
    queuePanelTitle: (areas: number, total: number) => string;
    overdueGroupsBadge: (n: number) => string;
    groupCount: (n: number) => string;
    overdueBadge: (mins: number) => string;
    flyTo: string;
    acknowledge: string;
    acknowledgeAllRoom: string;
    assignLabel: string;
    assignPlaceholder: string;
    noteLabel: string;
    notePlaceholder: string;
    saveWorkflow: string;
    resolve: string;
    recoveredPending: string;
    assigneePrefix: string;
    quickResolutionTitle: string;
    actionHintLabel: string;
    workflowLabels: Record<AlertWorkflowStatus, string>;
  };
  timeAnalysis: {
    groupAriaLabel: string;
    modesGroupAriaLabel: string;
    modes: {
      live: string;
      compare_1h: string;
      playback: string;
      typical_day: string;
    };
    noOneHourData: string;
    comparedOneHourAgo: string;
    playbackPlay: string;
    playbackPause: string;
    playbackStepPrev: string;
    playbackStepNext: string;
    playbackSliderAria: string;
    playbackNoHistory: string;
    playbackOrigin: (n: number) => string;
    playbackSpread: (n: number) => string;
    playbackRecovered: string;
    playbackNoEvents: string;
    typicalDayHourRange: string;
    typicalDayHourLabel: string;
    typicalDaySliderAria: string;
    typicalDayWestSunNote: string;
    typicalDayObservedNote: string;
    typicalDayBaselineNote: string;
  };
  report: {
    pngTitlePrefix: string;
    pdfTitlePrefix: string;
    summaryHeading: string;
    openAlertsEmpty: string;
    metricCol: string;
    modeCol: string;
    timestampCol: string;
    exporterCol: string;
    defaultExporter: string;
    floorHealthSummary: (g: number, a: number, p: number) => string;
    openAlertsLine: (n: number, overdue: number) => string;
    unassigned: string;
    roomCol: string;
    severityCol: string;
    statusCol: string;
    incidentCol: string;
    assigneeCol: string;
  };
  furniture: {
    layerToggle: string;
    editButton: string;
    exitEdit: string;
    opacityLabel: string;
    snapGridLabel: string;
    paletteTitle: string;
    addButton: string;
    emptyRoom: string;
    presetReadonlyHint: string;
    selectRoomHint: string;
    versionLabel: (v: number | null) => string;
    saveButton: string;
    savingButton: string;
    saveSuccess: string;
    reloadButton: string;
    conflictBanner: string;
    undoButton: string;
    redoButton: string;
    duplicateButton: string;
    duplicateRowButton: string;
    lockButton: string;
    unlockButton: string;
    deleteButton: string;
    lockedHint: string;
    outOfBoundsError: string;
    columnOverlapError: string;
    overlapError: string;
    itemsUnit: string;
    pairsUnit: string;
    changeNoteLabel: string;
    changeNotePlaceholder: string;
    auditTitle: string;
    auditEmpty: string;
    itemInspectorTitle: string;
    labelField: string;
    widthField: string;
    depthField: string;
    xMetersField: string;
    yMetersField: string;
    rotationField: string;
    alignTitle: string;
    alignActions: {
      left: string;
      centerX: string;
      right: string;
      top: string;
      middleY: string;
      bottom: string;
      distributeX: string;
      distributeY: string;
    };
  };
  panels: {
    buildingRoomsSummary: string;
    floorDiagnosticsSummary: string;
    studySummary: string;
    floorDiagnosticsTitle: string;
    devicesOnline: (online: number, total: number) => string;
    deltaT: string;
    blindspotZone: string;
    allRoomsList: string;
    bestRoomForStudy: string;
    quiet: string;
    a11ySummary: string;
    a11yCols: {
      room: string;
      floor: string;
      comfort: string;
      noise: string;
      temp: string;
      humidity: string;
      pm25: string;
      lux: string;
      co2: string;
    };
    drawerMetrics: {
      noise: string;
      temperature: string;
      humidity: string;
      lux: string;
      co2: string;
      pm25: string;
      wifi: string;
    };
    baysTitle: string;
    devicesTitle: string;
    noDevicesInRoom: string;
    noSensorData: string;
    selectPrompt: string;
    silentSensorBanner: (count: number) => string;
    silentSensorLink: string;
    presetBadge: string;
    noDataBadge: string;
  };
  roomTypes: Record<RoomType, string>;
  kiosk: {
    brandTitle: string;
    kioskBadge: string;
    bestRoomHeading: string;
    overviewHeading: string;
    avgComfort: string;
    optimalRooms: string;
    connectionLabel: string;
    realtimeLive: string;
    realtimePolling: string;
    floorRoomsTitle: (floor: number) => string;
    emptyFloor: string;
    comfortUnit: string;
    noise: string;
    pm25: string;
    temperature: string;
    humidity: string;
    dashboard: string;
    signIn: string;
    exitKiosk: string;
    noData: string;
    staleBadge: string;
    connectionLost: string;
  };
}

export const FLOORPLAN_UI_MESSAGES: Record<Locale, FloorplanUiMessages> = {
  vi: {
    title: 'Bản đồ tầng',
    subtitle: 'Trạng thái tiện nghi và cảm biến theo tầng.',
    breadcrumbAriaLabel: 'Vị trí trên bản đồ',
    floorPrefix: 'Tầng',
    floorOption: (n) => `Tầng ${n}`,
    roomsCountLabel: (n) => `${n} phòng`,
    floorsAllGroupAriaLabel: 'Chọn tầng',
    metricGroupAriaLabel: 'Chọn lớp chỉ số',
    metricShortLabels: {
      comfortScore: 'Điểm tiện nghi (LCS)',
      noiseAvg: 'Độ ồn',
      temperature: 'Nhiệt độ',
      humidity: 'Độ ẩm',
      lux: 'Ánh sáng',
      co2: 'CO2',
      pm2_5: 'PM2.5',
      wifiRssi: 'Wi-Fi RSSI',
    },
    metricFullLabels: {
      comfortScore: 'Điểm tiện nghi (LCS)',
      noiseAvg: 'Độ ồn trung bình',
      temperature: 'Nhiệt độ không khí',
      humidity: 'Độ ẩm tương đối',
      lux: 'Độ rọi ánh sáng',
      co2: 'Nồng độ khí CO2',
      pm2_5: 'Bụi mịn PM2.5',
      wifiRssi: 'Cường độ tín hiệu Wi-Fi',
    },
    metricUnits: {
      comfortScore: '0–100',
      noiseAvg: 'dBA',
      temperature: '°C',
      humidity: '%RH',
      lux: 'lx',
      co2: 'ppm',
      pm2_5: 'µg/m³',
      wifiRssi: 'dBm',
    },
    metricNormalRanges: {
      comfortScore: '≥ 75 điểm',
      noiseAvg: '< 50 dBA',
      temperature: '18 – 25,9 °C',
      humidity: '35 – 65 %RH',
      lux: '220 – 650 lx',
      co2: '< 800 ppm',
      pm2_5: '< 25 µg/m³',
      wifiRssi: '≥ -67 dBm',
    },
    metricAttentionRanges: {
      comfortScore: '60 – 74 điểm',
      noiseAvg: '50 – 64,9 dBA',
      temperature: '26 – 31,9 °C',
      humidity: '65 – 70 %RH',
      lux: '120 – 219 / > 650 lx',
      co2: '800 – 1199 ppm',
      pm2_5: '25 – 49,9 µg/m³',
      wifiRssi: '-75 – -68 dBm',
    },
    metricCriticalRanges: {
      comfortScore: '< 60 điểm',
      noiseAvg: '≥ 65 dBA',
      temperature: '≥ 32 °C / < 17 °C',
      humidity: '> 70 %RH',
      lux: '< 120 / ≥ 850 lx',
      co2: '≥ 1200 ppm',
      pm2_5: '≥ 50 µg/m³',
      wifiRssi: '< -75 dBm',
    },
    summary: {
      sectionAriaLabel: 'Tóm tắt trạng thái tòa nhà',
      filterGroupAriaLabel: 'Lọc theo trạng thái phòng',
      openAlerts: 'Cảnh báo mở',
      overdue: 'Tồn đọng',
      good: 'Tốt',
      attention: 'Lưu ý',
      poor: 'Xấu',
      allFilter: 'Tất cả',
      lastUpdated: 'Cập nhật',
      realtimeOnline: 'Trực tiếp',
      realtimeFallback: 'Làm mới 15s',
      noOpenAlerts: 'Không có cảnh báo mở',
      severityLabels: {
        CRITICAL: 'Khẩn cấp',
        HIGH: 'Cao',
        MEDIUM: 'Trung bình',
        LOW: 'Thấp',
      },
    },
    controls: {
      zoomIn: 'Phóng to',
      zoomOut: 'Thu nhỏ',
      fitFloor: 'Vừa tầng',
      fitRoom: 'Phóng to phòng',
      resetView: 'Đặt lại 1x',
      fullscreenEnter: 'Toàn màn hình',
      fullscreenExit: 'Thoát toàn màn hình',
      minimapTitle: 'Bản đồ thu nhỏ',
      cadToggle: 'Nền CAD',
      cadToggleTitle: 'Bật/tắt nền kiến trúc',
      onlyExceedingThreshold: 'Chỉ vùng vượt ngưỡng',
      onlyExceedingThresholdTitle: 'Làm dịu phòng đạt chuẩn, giữ nổi bật vùng vượt ngưỡng',
      reliabilityLayer: 'Độ tin cậy dữ liệu',
      reliabilityLayerTitle: 'Hiển thị vùng đo trực tiếp và vùng thiếu cảm biến',
      furnitureLayer: 'Lớp nội thất',
      exportPng: 'Xuất PNG',
      exportPdf: 'Xuất PDF',
      copyDeepLink: 'Sao chép liên kết',
      deepLinkCopied: 'Đã sao chép',
      northLabel: 'BẮC',
      scaleLabel: '76×57m',
      zoomToolbarAriaLabel: 'Điều khiển thu phóng và toàn màn hình',
      drawerOpen: 'Mở chi tiết',
      drawerClose: 'Đóng',
      viewRoomDetail: 'Chi tiết phòng',
      editRoomPolygon: 'Sửa ranh giới',
      compare1hDelta: 'Biến động 1h trước',
      toolbarCollapse: 'Thu gọn thanh công cụ bản đồ',
      toolbarExpand: 'Mở thanh công cụ bản đồ',
      toolbarLabel: 'Công cụ',
    },
    legend: {
      titlePrefix: 'Chú giải thang màu',
      scaleLabel: 'Thang màu',
      unitLabel: 'Đơn vị',
      comfortGood: 'Tốt (≥ 75)',
      comfortModerate: 'Trung bình (60–74)',
      comfortPoor: 'Kém (< 60)',
      noData: 'Chưa có dữ liệu',
      monochromeRangeLabel: 'Thang đơn sắc (#EDF3F7 → #6F9FC4)',
      statusNormal: 'Đạt chuẩn',
      statusAttention: 'Lưu ý',
      statusCritical: 'Vượt ngưỡng',
      ariaLabel: 'Chú giải màu và ngưỡng',
      collapse: 'Thu gọn chú giải',
      expand: 'Mở chú giải',
      collapsedLabel: 'Chú giải',
    },
    tree: {
      ariaLabel: 'Danh sách tầng và phòng',
      title: 'Tầng & Phòng',
      searchPlaceholder: 'Tìm mã, tên phòng...',
      onlyAlerts: 'Chỉ cảnh báo',
      empty: 'Không tìm thấy phòng phù hợp.',
      collapsePanel: 'Thu gọn cây điều hướng',
      collapseShort: 'Thu gọn',
      expandPanel: 'Mở cây điều hướng',
      floorPrefix: 'Tầng',
      allFloorSummary: 'Toàn tầng',
      roomsCount: (n) => `${n} phòng`,
      openAlertCount: (n) => `${n} cảnh báo mở`,
      pointsSuffix: 'đ',
    },
    popover: {
      scoreUnit: '/100',
      trendTitle: 'Xu hướng gần đây',
      staleLabel: 'Dữ liệu trễ',
      handleAndInspect: 'Xử lý & Xem chi tiết',
      openRoomDetail: 'Mở chi tiết phòng',
      noDataValue: '—',
      subMetrics: {
        comfortScore: 'Tiện nghi',
        noiseAvg: 'Độ ồn',
        temperature: 'Nhiệt độ',
        humidity: 'Độ ẩm',
        lux: 'Ánh sáng',
        co2: 'CO2',
        pm2_5: 'PM2.5',
        wifiRssi: 'Wi-Fi',
      },
    },
    reliability: {
      sectionTitle: 'Độ tin cậy số liệu',
      MEASURED: {
        badge: 'Đo trực tiếp',
        quality: 'Cao',
        tooltip: 'Đo trực tiếp từ cảm biến trong phòng.',
      },
      INTERPOLATED: {
        badge: 'Ước lượng nội suy',
        quality: 'Khá',
        tooltip: 'Nội suy từ cảm biến lân cận trong cùng phòng.',
      },
      BLINDSPOT: {
        badge: 'Chưa có cảm biến',
        quality: 'Vùng mù',
        tooltip: 'Khu vực ngoài vùng phủ cảm biến hiện tại.',
      },
      BLINDSPOT_OFFLINE: {
        badge: 'Mất tín hiệu đo',
        quality: 'Vùng mù',
        tooltip: 'Cảm biến trong phòng đang mất kết nối.',
      },
      REFERENCE_PRESET: {
        badge: 'Số liệu tham khảo',
        quality: 'Tham khảo',
        tooltip: 'Phòng chưa lắp đặt cảm biến vật lý.',
      },
      STALE: {
        badge: 'Dữ liệu trễ',
        quality: 'Cũ > 2p',
        tooltip: 'Dữ liệu cũ hơn ngưỡng 2 phút.',
      },
    },
    alerts: {
      panelTitle: 'Xử lý cảnh báo trên bản đồ',
      queuePanelTitle: (areas, total) => `Cảnh báo theo phòng: ${areas} khu vực (${total} sự cố)`,
      overdueGroupsBadge: (n) => `${n} tồn đọng`,
      groupCount: (n) => `${n} cảnh báo`,
      overdueBadge: (mins) => `Tồn đọng ${mins} phút`,
      flyTo: 'Tới phòng',
      acknowledge: 'Xác nhận',
      acknowledgeAllRoom: 'Xác nhận cả phòng',
      assignLabel: 'Giao việc · Phụ trách',
      assignPlaceholder: 'Tên hoặc mã nhân sự...',
      noteLabel: 'Ghi chú xử lý',
      notePlaceholder: 'Ghi chú xử lý...',
      saveWorkflow: 'Lưu trạng thái',
      resolve: 'Đã xử lý',
      recoveredPending: 'Đã êm · Chờ đóng',
      assigneePrefix: 'Phụ trách',
      quickResolutionTitle: 'Chọn nhanh nguyên nhân',
      actionHintLabel: 'Gợi ý xử lý',
      workflowLabels: {
        NEW: 'Mới',
        ACKNOWLEDGED: 'Đã xác nhận',
        IN_PROGRESS: 'Đang xử lý',
        RESOLVED: 'Đã xử lý',
      },
    },
    timeAnalysis: {
      groupAriaLabel: 'Chế độ thời gian và xuất báo cáo',
      modesGroupAriaLabel: 'Chọn mốc thời gian',
      modes: {
        live: 'Trực tiếp',
        compare_1h: 'So sánh 1h trước',
        playback: 'Phát lại sự kiện',
        typical_day: 'Ngày điển hình',
      },
      noOneHourData: 'Chưa đủ dữ liệu -1h',
      comparedOneHourAgo: 'so với 1h trước',
      playbackPlay: 'Phát',
      playbackPause: 'Dừng',
      playbackStepPrev: 'Mốc trước',
      playbackStepNext: 'Mốc sau',
      playbackSliderAria: 'Chọn mốc phát lại sự kiện',
      playbackNoHistory: 'Chưa có dữ liệu',
      playbackOrigin: (n) => `Khởi phát sự cố (#${n})`,
      playbackSpread: (n) => `Lan truyền (#${n})`,
      playbackRecovered: 'Ổn định',
      playbackNoEvents: 'Không có phòng vượt ngưỡng trong khung này.',
      typicalDayHourRange: '07:00 – 21:00',
      typicalDayHourLabel: 'Khung giờ',
      typicalDaySliderAria: 'Chọn giờ trong ngày điển hình',
      typicalDayWestSunNote: 'Cao điểm bức xạ kính cánh Tây & mật độ đọc',
      typicalDayObservedNote: 'Trung bình quan sát lịch sử theo giờ',
      typicalDayBaselineNote: 'Mô hình theo giờ (dưới 7 ngày lịch sử)',
    },
    report: {
      pngTitlePrefix: 'BÁO CÁO GIÁM SÁT KHÔNG GIAN THƯ VIỆN TQB',
      pdfTitlePrefix: 'BÁO CÁO HIỆN TRẠNG KHÔNG GIAN THƯ VIỆN TQB',
      summaryHeading: 'Tóm tắt vận hành & Cảnh báo mở',
      openAlertsEmpty: 'Không có cảnh báo đang mở.',
      metricCol: 'Chỉ số',
      modeCol: 'Chế độ',
      timestampCol: 'Mốc thời gian',
      exporterCol: 'Người xuất',
      defaultExporter: 'Quản lý thư viện',
      floorHealthSummary: (g, a, p) => `Sức khỏe tầng: ● ${g} Tốt · ▲ ${a} Lưu ý · ◆ ${p} Xấu`,
      openAlertsLine: (n, overdue) => `Tổng cảnh báo mở: ${n} (Tồn đọng: ${overdue})`,
      unassigned: 'Chưa phân công',
      roomCol: 'Phòng',
      severityCol: 'Mức độ',
      statusCol: 'Trạng thái',
      incidentCol: 'Sự cố',
      assigneeCol: 'Phụ trách',
    },
    furniture: {
      layerToggle: 'Lớp nội thất',
      editButton: 'Sửa nội thất',
      exitEdit: 'Thoát chỉnh sửa',
      opacityLabel: 'Độ mờ',
      snapGridLabel: 'Hút lưới 0.10m',
      paletteTitle: 'Nội thất (1:100)',
      addButton: 'Thêm',
      emptyRoom: 'Chưa có nội thất.',
      presetReadonlyHint: 'Phòng tham khảo chưa có bản ghi — chọn phòng thật để lưu.',
      selectRoomHint: 'Chọn phòng để xem hoặc chỉnh sửa nội thất.',
      versionLabel: (v) => (v !== null ? `v${v}` : 'Bản nháp'),
      saveButton: 'Lưu bố cục',
      savingButton: 'Đang lưu...',
      saveSuccess: 'Đã lưu bố cục nội thất.',
      reloadButton: 'Tải lại',
      conflictBanner: 'Bố cục đã thay đổi từ phiên khác. Tải lại trước khi lưu.',
      undoButton: 'Hoàn tác',
      redoButton: 'Làm lại',
      duplicateButton: 'Nhân bản',
      duplicateRowButton: 'Nhân bản ×3',
      lockButton: 'Khóa',
      unlockButton: 'Mở khóa',
      deleteButton: 'Xóa',
      lockedHint: 'Mở khóa đối tượng trước khi chỉnh sửa hoặc xóa.',
      outOfBoundsError: 'Vượt ngoài ranh giới tường phòng',
      columnOverlapError: 'Chồng lên cột chịu lực',
      overlapError: 'Chồng lấn lên nội thất khác',
      itemsUnit: 'đối tượng',
      pairsUnit: 'cặp',
      changeNoteLabel: 'Ghi chú thay đổi',
      changeNotePlaceholder: 'Ghi chú ngắn...',
      auditTitle: 'Nhật ký chỉnh sửa',
      auditEmpty: 'Chưa có lịch sử.',
      itemInspectorTitle: 'Thông số (1:100)',
      labelField: 'Nhãn',
      widthField: 'Rộng (m)',
      depthField: 'Sâu (m)',
      xMetersField: 'Tâm X (m)',
      yMetersField: 'Tâm Y (m)',
      rotationField: 'Xoay (°)',
      alignTitle: 'Căn hàng',
      alignActions: {
        left: 'Trái',
        centerX: 'Giữa dọc',
        right: 'Phải',
        top: 'Trên',
        middleY: 'Giữa ngang',
        bottom: 'Dưới',
        distributeX: 'Dàn ngang',
        distributeY: 'Dàn dọc',
      },
    },
    panels: {
      buildingRoomsSummary: 'Phòng theo tầng',
      floorDiagnosticsSummary: 'Chẩn đoán tầng',
      studySummary: 'Gợi ý học tập',
      floorDiagnosticsTitle: 'Hạ tầng tầng đang xem',
      devicesOnline: (online, total) => `${online}/${total} online`,
      deltaT: 'Lệch nhiệt (ΔT)',
      blindspotZone: 'Vùng thiếu cảm biến',
      allRoomsList: 'Phòng trên tầng',
      bestRoomForStudy: 'Phòng phù hợp nhất',
      quiet: 'Yên tĩnh',
      a11ySummary: 'Bảng tóm tắt chỉ số phòng',
      a11yCols: {
        room: 'Phòng',
        floor: 'Tầng',
        comfort: 'Tiện nghi',
        noise: 'Độ ồn',
        temp: 'Nhiệt độ',
        humidity: 'Độ ẩm',
        pm25: 'PM2.5',
        lux: 'Ánh sáng',
        co2: 'CO2',
      },
      drawerMetrics: {
        noise: 'Độ ồn',
        temperature: 'Nhiệt độ',
        humidity: 'Độ ẩm',
        lux: 'Ánh sáng',
        co2: 'CO2',
        pm25: 'PM2.5',
        wifi: 'Wi-Fi',
      },
      baysTitle: 'Phân khu bàn đọc',
      devicesTitle: 'Thiết bị trên tầng',
      noDevicesInRoom: 'Chưa có thiết bị.',
      noSensorData: 'Chưa có dữ liệu cảm biến.',
      selectPrompt: 'Chọn phòng trên bản đồ để xem chi tiết.',
      silentSensorBanner: (count) => `${count} cảm biến đang im lặng/mất kết nối`,
      silentSensorLink: 'Kiểm tra thiết bị',
      presetBadge: 'Tham khảo',
      noDataBadge: 'Không dữ liệu',
    },
    roomTypes: {
      STUDY_ROOM: 'Phòng đọc',
      BOOK_STORAGE: 'Kho sách / Bảo quản',
      CIRCULATION_HALL: 'Sảnh lưu thông',
    },
    kiosk: {
      brandTitle: 'Thư viện Tạ Quang Bửu — TQB',
      kioskBadge: 'Kiosk tra cứu',
      bestRoomHeading: 'Phòng phù hợp nhất lúc này',
      overviewHeading: 'Tổng quan tòa nhà',
      avgComfort: 'Tiện nghi trung bình',
      optimalRooms: 'Phòng đạt chuẩn',
      connectionLabel: 'Kết nối',
      realtimeLive: 'Trực tiếp',
      realtimePolling: 'Làm mới 15s',
      floorRoomsTitle: (floor) => `Phòng Tầng ${floor}`,
      emptyFloor: 'Không có phòng trên tầng này.',
      comfortUnit: '/100',
      noise: 'Độ ồn',
      pm25: 'PM2.5',
      temperature: 'Nhiệt độ',
      humidity: 'Độ ẩm',
      dashboard: 'Bảng điều khiển',
      signIn: 'Đăng nhập',
      exitKiosk: 'Thoát Kiosk',
      noData: 'Chưa có dữ liệu',
      staleBadge: 'Dữ liệu cũ',
      connectionLost: 'Mất kết nối',
    },
  },
  en: {
    title: 'Floorplan',
    subtitle: 'Environmental comfort and sensor status by floor.',
    breadcrumbAriaLabel: 'Map location path',
    floorPrefix: 'Floor',
    floorOption: (n) => `Floor ${n}`,
    roomsCountLabel: (n) => `${n} rooms`,
    floorsAllGroupAriaLabel: 'Select floor',
    metricGroupAriaLabel: 'Select metric layer',
    metricShortLabels: {
      comfortScore: 'Comfort Score (LCS)',
      noiseAvg: 'Noise',
      temperature: 'Temperature',
      humidity: 'Humidity',
      lux: 'Illuminance',
      co2: 'CO2',
      pm2_5: 'PM2.5',
      wifiRssi: 'Wi-Fi RSSI',
    },
    metricFullLabels: {
      comfortScore: 'Library Comfort Score (LCS)',
      noiseAvg: 'Average Noise',
      temperature: 'Air Temperature',
      humidity: 'Relative Humidity',
      lux: 'Illuminance',
      co2: 'CO2 Concentration',
      pm2_5: 'PM2.5 Fine Particulate',
      wifiRssi: 'Wi-Fi Signal Strength',
    },
    metricUnits: {
      comfortScore: '0–100',
      noiseAvg: 'dBA',
      temperature: '°C',
      humidity: '%RH',
      lux: 'lx',
      co2: 'ppm',
      pm2_5: 'µg/m³',
      wifiRssi: 'dBm',
    },
    metricNormalRanges: {
      comfortScore: '≥ 75 pts',
      noiseAvg: '< 50 dBA',
      temperature: '18 – 25.9 °C',
      humidity: '35 – 65 %RH',
      lux: '220 – 650 lx',
      co2: '< 800 ppm',
      pm2_5: '< 25 µg/m³',
      wifiRssi: '≥ -67 dBm',
    },
    metricAttentionRanges: {
      comfortScore: '60 – 74 pts',
      noiseAvg: '50 – 64.9 dBA',
      temperature: '26 – 31.9 °C',
      humidity: '65 – 70 %RH',
      lux: '120 – 219 / > 650 lx',
      co2: '800–1199 ppm',
      pm2_5: '25 – 49.9 µg/m³',
      wifiRssi: '-75 – -68 dBm',
    },
    metricCriticalRanges: {
      comfortScore: '< 60 pts',
      noiseAvg: '≥ 65 dBA',
      temperature: '≥ 32 °C / < 17 °C',
      humidity: '> 70 %RH',
      lux: '< 120 / ≥ 850 lx',
      co2: '≥ 1200 ppm',
      pm2_5: '≥ 50 µg/m³',
      wifiRssi: '< -75 dBm',
    },
    summary: {
      sectionAriaLabel: 'Building status summary',
      filterGroupAriaLabel: 'Filter rooms by status',
      openAlerts: 'Open alerts',
      overdue: 'Overdue',
      good: 'Good',
      attention: 'Caution',
      poor: 'Poor',
      allFilter: 'All',
      lastUpdated: 'Updated',
      realtimeOnline: 'Live',
      realtimeFallback: '15s polling',
      noOpenAlerts: 'No open alerts',
      severityLabels: {
        CRITICAL: 'Critical',
        HIGH: 'High',
        MEDIUM: 'Medium',
        LOW: 'Low',
      },
    },
    controls: {
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      fitFloor: 'Fit floor',
      fitRoom: 'Focus room',
      resetView: 'Reset 1x',
      fullscreenEnter: 'Fullscreen',
      fullscreenExit: 'Exit fullscreen',
      minimapTitle: 'Overview minimap',
      cadToggle: 'CAD Layer',
      cadToggleTitle: 'Toggle architectural CAD underlay',
      onlyExceedingThreshold: 'Exceeding only',
      onlyExceedingThresholdTitle: 'Mute compliant rooms and highlight threshold exceedances',
      reliabilityLayer: 'Data reliability',
      reliabilityLayerTitle: 'Show measured coverage vs blindspot areas',
      furnitureLayer: 'Furniture',
      exportPng: 'Export PNG',
      exportPdf: 'Export PDF',
      copyDeepLink: 'Copy link',
      deepLinkCopied: 'Copied',
      northLabel: 'NORTH',
      scaleLabel: '76×57m',
      zoomToolbarAriaLabel: 'Zoom and fullscreen controls',
      drawerOpen: 'Inspect room',
      drawerClose: 'Close',
      viewRoomDetail: 'Room detail',
      editRoomPolygon: 'Edit boundary',
      compare1hDelta: '1h delta',
      toolbarCollapse: 'Collapse map toolbar',
      toolbarExpand: 'Expand map toolbar',
      toolbarLabel: 'Tools',
    },
    legend: {
      titlePrefix: 'Scale',
      scaleLabel: 'Color scale',
      unitLabel: 'Unit',
      comfortGood: 'Good (≥ 75)',
      comfortModerate: 'Moderate (60–74)',
      comfortPoor: 'Poor (< 60)',
      noData: 'No data',
      monochromeRangeLabel: 'Monochrome scale (#EDF3F7 → #6F9FC4)',
      statusNormal: 'Optimal',
      statusAttention: 'Caution',
      statusCritical: 'Exceeding',
      ariaLabel: 'Color legend and thresholds',
      collapse: 'Collapse legend',
      expand: 'Expand legend',
      collapsedLabel: 'Legend',
    },
    tree: {
      ariaLabel: 'Floors and rooms navigation tree',
      title: 'Floors & Rooms',
      searchPlaceholder: 'Search room code or name...',
      onlyAlerts: 'Alerts only',
      empty: 'No matching rooms.',
      collapsePanel: 'Collapse room tree',
      collapseShort: 'Collapse',
      expandPanel: 'Expand room tree',
      floorPrefix: 'Floor',
      allFloorSummary: 'Entire floor',
      roomsCount: (n) => `${n} rooms`,
      openAlertCount: (n) => `${n} open alerts`,
      pointsSuffix: 'pt',
    },
    popover: {
      scoreUnit: '/100',
      trendTitle: 'Recent trend',
      staleLabel: 'Stale data',
      handleAndInspect: 'Inspect & handle',
      openRoomDetail: 'Open room detail',
      noDataValue: '—',
      subMetrics: {
        comfortScore: 'Comfort',
        noiseAvg: 'Noise',
        temperature: 'Temp',
        humidity: 'Humidity',
        lux: 'Light',
        co2: 'CO2',
        pm2_5: 'PM2.5',
        wifiRssi: 'Wi-Fi',
      },
    },
    reliability: {
      sectionTitle: 'Data reliability',
      MEASURED: {
        badge: 'Direct measurement',
        quality: 'High',
        tooltip: 'Measured directly by active sensors inside the room.',
      },
      INTERPOLATED: {
        badge: 'Interpolated',
        quality: 'Fair',
        tooltip: 'Estimated from nearby sensors within the same space.',
      },
      BLINDSPOT: {
        badge: 'No sensor coverage',
        quality: 'Blindspot',
        tooltip: 'Zone lies outside current sensor coverage.',
      },
      BLINDSPOT_OFFLINE: {
        badge: 'Signal lost',
        quality: 'Blindspot',
        tooltip: 'All sensors in this room are offline.',
      },
      REFERENCE_PRESET: {
        badge: 'Reference baseline',
        quality: 'Reference',
        tooltip: 'No physical sensor installed yet.',
      },
      STALE: {
        badge: 'Delayed data',
        quality: 'Stale > 2m',
        tooltip: 'Sensor reading is older than the 2-minute threshold.',
      },
    },
    alerts: {
      panelTitle: 'Floorplan alert handling',
      queuePanelTitle: (areas, total) => `Alerts by room: ${areas} areas (${total} incidents)`,
      overdueGroupsBadge: (n) => `${n} overdue`,
      groupCount: (n) => `${n} alerts`,
      overdueBadge: (mins) => `Overdue ${mins}m`,
      flyTo: 'Locate',
      acknowledge: 'Acknowledge',
      acknowledgeAllRoom: 'Acknowledge room',
      assignLabel: 'Assign · Owner',
      assignPlaceholder: 'Staff name or ID...',
      noteLabel: 'Note',
      notePlaceholder: 'Action note...',
      saveWorkflow: 'Save workflow',
      resolve: 'Resolve',
      recoveredPending: 'Recovered · Ready',
      assigneePrefix: 'Assignee',
      quickResolutionTitle: 'Quick cause',
      actionHintLabel: 'Next step',
      workflowLabels: {
        NEW: 'New',
        ACKNOWLEDGED: 'Acknowledged',
        IN_PROGRESS: 'In progress',
        RESOLVED: 'Resolved',
      },
    },
    timeAnalysis: {
      groupAriaLabel: 'Time modes and exports',
      modesGroupAriaLabel: 'Select time mode',
      modes: {
        live: 'Live',
        compare_1h: '1h comparison',
        playback: 'Event playback',
        typical_day: 'Typical day',
      },
      noOneHourData: 'Insufficient -1h history',
      comparedOneHourAgo: 'vs 1h ago',
      playbackPlay: 'Play',
      playbackPause: 'Pause',
      playbackStepPrev: 'Previous frame',
      playbackStepNext: 'Next frame',
      playbackSliderAria: 'Event playback timeline',
      playbackNoHistory: 'No history frames',
      playbackOrigin: (n) => `Origin (#${n})`,
      playbackSpread: (n) => `Propagated (#${n})`,
      playbackRecovered: 'Stabilized',
      playbackNoEvents: 'No exceeding rooms in this playback frame.',
      typicalDayHourRange: '07:00 – 21:00',
      typicalDayHourLabel: 'Hour',
      typicalDaySliderAria: 'Select typical day hour',
      typicalDayWestSunNote: 'Peak West-wing solar load & study occupancy',
      typicalDayObservedNote: 'Historical hourly observed average',
      typicalDayBaselineNote: 'Architectural hourly profile (< 7d history)',
    },
    report: {
      pngTitlePrefix: 'TQB LIBRARY ENVIRONMENTAL FLOORPLAN REPORT',
      pdfTitlePrefix: 'TQB LIBRARY MICROCLIMATE & ACOUSTICS REPORT',
      summaryHeading: 'Operations Summary & Open Alerts',
      openAlertsEmpty: 'No open alerts at export time.',
      metricCol: 'Metric',
      modeCol: 'Mode',
      timestampCol: 'Timestamp',
      exporterCol: 'Exported by',
      defaultExporter: 'Library Manager',
      floorHealthSummary: (g, a, p) => `Floor health: ● ${g} Good · ▲ ${a} Caution · ◆ ${p} Poor`,
      openAlertsLine: (n, overdue) => `Open alerts: ${n} (Overdue: ${overdue})`,
      unassigned: 'Unassigned',
      roomCol: 'Room',
      severityCol: 'Severity',
      statusCol: 'Status',
      incidentCol: 'Incident',
      assigneeCol: 'Assignee',
    },
    furniture: {
      layerToggle: 'Furniture layer',
      editButton: 'Edit furniture',
      exitEdit: 'Exit edit',
      opacityLabel: 'Opacity',
      snapGridLabel: '0.10m snap',
      paletteTitle: 'Furniture (1:100)',
      addButton: 'Add',
      emptyRoom: 'No furniture items.',
      presetReadonlyHint: 'Reference room — select a saved DB room to persist layout.',
      selectRoomHint: 'Select a room to view or edit furniture layout.',
      versionLabel: (v) => (v !== null ? `v${v}` : 'Draft'),
      saveButton: 'Save layout',
      savingButton: 'Saving...',
      saveSuccess: 'Furniture layout saved.',
      reloadButton: 'Reload',
      conflictBanner: 'Layout changed elsewhere. Reload latest version before saving.',
      undoButton: 'Undo',
      redoButton: 'Redo',
      duplicateButton: 'Duplicate',
      duplicateRowButton: 'Duplicate ×3',
      lockButton: 'Lock',
      unlockButton: 'Unlock',
      deleteButton: 'Delete',
      lockedHint: 'Unlock item before moving, resizing, or deleting.',
      outOfBoundsError: 'Exceeds room wall boundary',
      columnOverlapError: 'Overlaps structural column',
      overlapError: 'Overlaps another item',
      itemsUnit: 'items',
      pairsUnit: 'pairs',
      changeNoteLabel: 'Change note',
      changeNotePlaceholder: 'Brief note...',
      auditTitle: 'Layout history',
      auditEmpty: 'No edits recorded.',
      itemInspectorTitle: 'Item dimensions (1:100)',
      labelField: 'Label',
      widthField: 'Width (m)',
      depthField: 'Depth (m)',
      xMetersField: 'Center X (m)',
      yMetersField: 'Center Y (m)',
      rotationField: 'Rotation (°)',
      alignTitle: 'Align selection',
      alignActions: {
        left: 'Left',
        centerX: 'Center X',
        right: 'Right',
        top: 'Top',
        middleY: 'Middle Y',
        bottom: 'Bottom',
        distributeX: 'Distribute H',
        distributeY: 'Distribute V',
      },
    },
    panels: {
      buildingRoomsSummary: 'Rooms by floor',
      floorDiagnosticsSummary: 'Floor diagnostics',
      studySummary: 'Recommended space',
      floorDiagnosticsTitle: 'Floor infrastructure',
      devicesOnline: (online, total) => `${online}/${total} online`,
      deltaT: 'Thermal spread (ΔT)',
      blindspotZone: 'Uncovered zones',
      allRoomsList: 'Rooms on floor',
      bestRoomForStudy: 'Best study room',
      quiet: 'Quiet',
      a11ySummary: 'Room metrics summary table',
      a11yCols: {
        room: 'Room',
        floor: 'Floor',
        comfort: 'Comfort',
        noise: 'Noise',
        temp: 'Temp',
        humidity: 'Humidity',
        pm25: 'PM2.5',
        lux: 'Light',
        co2: 'CO2',
      },
      drawerMetrics: {
        noise: 'Noise',
        temperature: 'Temperature',
        humidity: 'Humidity',
        lux: 'Light',
        co2: 'CO2',
        pm25: 'PM2.5',
        wifi: 'Wi-Fi',
      },
      baysTitle: 'Reading bays',
      devicesTitle: 'Floor devices',
      noDevicesInRoom: 'No devices.',
      noSensorData: 'No sensor data.',
      selectPrompt: 'Select a room on the floorplan to inspect.',
      silentSensorBanner: (count) => `${count} sensor(s) silent or disconnected`,
      silentSensorLink: 'Check devices',
      presetBadge: 'Reference',
      noDataBadge: 'No data',
    },
    roomTypes: {
      STUDY_ROOM: 'Study room',
      BOOK_STORAGE: 'Book storage',
      CIRCULATION_HALL: 'Circulation hall',
    },
    kiosk: {
      brandTitle: 'Ta Quang Buu Library — TQB',
      kioskBadge: 'Public Kiosk',
      bestRoomHeading: 'Best room right now',
      overviewHeading: 'Building overview',
      avgComfort: 'Avg comfort score',
      optimalRooms: 'Optimal rooms',
      connectionLabel: 'Stream',
      realtimeLive: 'Live',
      realtimePolling: '15s polling',
      floorRoomsTitle: (floor) => `Floor ${floor} rooms`,
      emptyFloor: 'No rooms on this floor.',
      comfortUnit: '/100',
      noise: 'Noise',
      pm25: 'PM2.5',
      temperature: 'Temp',
      humidity: 'Humidity',
      dashboard: 'Dashboard',
      signIn: 'Sign in',
      exitKiosk: 'Exit kiosk',
      noData: 'No data',
      staleBadge: 'Stale data',
      connectionLost: 'Disconnected',
    },
  },
};
