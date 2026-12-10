package com.example.AIoTLibTQB.service;

import com.example.AIoTLibTQB.document.Alert;
import com.example.AIoTLibTQB.document.Role;
import com.example.AIoTLibTQB.document.Room;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.enums.AlertSeverity;
import com.example.AIoTLibTQB.enums.AlertStatus;
import com.example.AIoTLibTQB.enums.AlertType;
import com.example.AIoTLibTQB.repository.AlertRepository;
import com.example.AIoTLibTQB.repository.RoomRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Ticker;
import jakarta.annotation.PostConstruct;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.experimental.FieldDefaults;
import lombok.experimental.NonFinal;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.lang.Nullable;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

@Slf4j
@Service
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class AlertEmailNotificationService {

    static final String DEFAULT_FROM_ADDRESS = "noreply@aiotlibtqb.edu.vn";
    static final long DEFAULT_COOLDOWN_MINUTES = 30L;
    static final long DEFAULT_HIGH_ESCALATION_MINUTES = 10L;
    static final int DB_SAVE_MAX_RETRIES = 3;
    static final ZoneId DISPLAY_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    static final DateTimeFormatter DISPLAY_TIME_FORMAT =
            DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss z").withZone(DISPLAY_ZONE);
    static final Pattern EMAIL_PATTERN = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    JavaMailSender mailSender;
    UserRepository userRepository;
    AlertRepository alertRepository;
    RoomRepository roomRepository;
    Clock clock;
    boolean enabled;
    String fromAddress;
    Duration cooldownDuration;
    Duration highEscalationDuration;
    Executor mailExecutor;

    @NonFinal
    MongoTemplate mongoTemplate;

    @Getter
    Cache<String, Instant> roomCooldownCache;

    Cache<String, AlertSeverity> roomCooldownSeverityCache;

    Cache<String, Boolean> emailedAlertIdsCache;

    Cache<String, List<String>> recipientsCache;

    @Autowired(required = false)
    public void setMongoTemplate(MongoTemplate mongoTemplate) {
        this.mongoTemplate = mongoTemplate;
    }

    public Set<String> getEmailedAlertIds() {
        return emailedAlertIdsCache.asMap().keySet();
    }

    public AlertEmailNotificationService(
            JavaMailSender mailSender,
            UserRepository userRepository,
            AlertRepository alertRepository,
            Clock clock
    ) {
        this(
                mailSender,
                userRepository,
                alertRepository,
                clock,
                null,
                true,
                DEFAULT_FROM_ADDRESS,
                DEFAULT_COOLDOWN_MINUTES,
                DEFAULT_HIGH_ESCALATION_MINUTES
        );
    }

    public AlertEmailNotificationService(
            @Nullable JavaMailSender mailSender,
            @Nullable UserRepository userRepository,
            @Nullable AlertRepository alertRepository,
            @Nullable Clock clock,
            @Nullable RoomRepository roomRepository,
            boolean enabled,
            String fromAddress,
            long cooldownMinutes,
            long highEscalationMinutes
    ) {
        this(
                mailSender,
                userRepository,
                alertRepository,
                clock,
                roomRepository,
                enabled,
                fromAddress,
                cooldownMinutes,
                highEscalationMinutes,
                null
        );
    }

    @Autowired
    public AlertEmailNotificationService(
            @Nullable JavaMailSender mailSender,
            @Nullable UserRepository userRepository,
            @Nullable AlertRepository alertRepository,
            @Nullable Clock clock,
            @Nullable RoomRepository roomRepository,
            @Value("${app.alert.email.enabled:false}") boolean enabled,
            @Value("${app.alert.email.from:" + DEFAULT_FROM_ADDRESS + "}") String fromAddress,
            @Value("${app.alert.email.cooldown-minutes:" + DEFAULT_COOLDOWN_MINUTES + "}") long cooldownMinutes,
            @Value("${app.alert.email.high-escalation-minutes:" + DEFAULT_HIGH_ESCALATION_MINUTES + "}") long highEscalationMinutes,
            @Qualifier("mailExecutor") @Nullable Executor mailExecutor
    ) {
        this.mailSender = mailSender;
        this.userRepository = userRepository;
        this.alertRepository = alertRepository;
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.roomRepository = roomRepository;
        this.enabled = enabled;
        this.fromAddress = (fromAddress != null && !fromAddress.isBlank()) ? fromAddress.trim() : DEFAULT_FROM_ADDRESS;
        long safeCooldownMinutes = Math.max(0L, cooldownMinutes);
        long safeEscalationMinutes = Math.max(0L, highEscalationMinutes);
        this.cooldownDuration = Duration.ofMinutes(safeCooldownMinutes);
        this.highEscalationDuration = Duration.ofMinutes(safeEscalationMinutes);
        this.mailExecutor = mailExecutor != null ? mailExecutor : Runnable::run;

        long baseMillis = this.clock.millis();
        Ticker clockTicker = () -> Math.max(0L, this.clock.millis() - baseMillis) * 1_000_000L;
        Caffeine<Object, Object> cacheBuilder = Caffeine.newBuilder()
                .ticker(clockTicker)
                .maximumSize(2000);
        if (safeCooldownMinutes > 0) {
            cacheBuilder.expireAfterWrite(safeCooldownMinutes, TimeUnit.MINUTES);
        }
        this.roomCooldownCache = cacheBuilder.build();
        Caffeine<Object, Object> sevCacheBuilder = Caffeine.newBuilder()
                .ticker(clockTicker)
                .maximumSize(2000);
        if (safeCooldownMinutes > 0) {
            sevCacheBuilder.expireAfterWrite(safeCooldownMinutes, TimeUnit.MINUTES);
        }
        this.roomCooldownSeverityCache = sevCacheBuilder.build();
        this.emailedAlertIdsCache = Caffeine.newBuilder()
                .ticker(clockTicker)
                .maximumSize(10_000)
                .expireAfterWrite(24, TimeUnit.HOURS)
                .build();
        this.recipientsCache = Caffeine.newBuilder()
                .ticker(clockTicker)
                .maximumSize(200)
                .expireAfterWrite(60, TimeUnit.SECONDS)
                .build();
    }

    @PostConstruct
    void logConfigurationStatus() {
        if (enabled && mailSender == null) {
            log.error("CRITICAL EMAIL CONFIG ERROR: app.alert.email.enabled=true but JavaMailSender bean is unavailable (check SPRING_MAIL_* settings).");
        }
    }

    @Async("mailExecutor")
    public void onAlertFiredOrEscalated(Alert alert) {
        if (!isOperational() || alert == null || alert.getId() == null || alert.getId().isBlank()) {
            return;
        }
        if (alert.getStatus() == AlertStatus.RESOLVED) {
            return;
        }
        if (alert.getSeverity() != AlertSeverity.CRITICAL) {
            return;
        }
        trySendOpeningEmail(
                alert,
                false,
                "Cảnh báo mức CRITICAL phát sinh (hoặc leo thang) yêu cầu xử lý khẩn cấp."
        );
    }

    @Scheduled(fixedRate = 60000)
    public void scanUnacknowledgedHighAlerts() {
        if (!isOperational() || alertRepository == null) {
            return;
        }
        List<Alert> firingAlerts;
        try {
            firingAlerts = alertRepository.findByStatus(AlertStatus.FIRING);
        } catch (Exception ex) {
            log.warn("Failed to query FIRING alerts for email escalation: {}", ex.getMessage());
            return;
        }
        if (firingAlerts == null || firingAlerts.isEmpty()) {
            return;
        }

        Instant now = clock.instant();
        Instant cutoff = now.minus(highEscalationDuration);
        String reason = String.format(
                Locale.ROOT,
                "Cảnh báo mức HIGH vẫn đang ở trạng thái FIRING quá %d phút mà chưa được tiếp nhận (ACK).",
                highEscalationDuration.toMinutes()
        );

        for (Alert alert : firingAlerts) {
            if (alert == null || alert.getId() == null || alert.getId().isBlank()) {
                continue;
            }
            if (alert.getStatus() != AlertStatus.FIRING) {
                continue;
            }
            if (alert.getSeverity() != AlertSeverity.HIGH) {
                continue;
            }
            if (alert.getStartedAt() == null || alert.getStartedAt().isAfter(cutoff)) {
                continue;
            }
            if (emailedAlertIdsCache.getIfPresent(alert.getId()) != null || alert.getOpeningEmailSentAt() != null) {
                continue;
            }
            mailExecutor.execute(() -> trySendOpeningEmail(alert, true, reason));
        }
    }

    @Async("mailExecutor")
    public void onAlertResolved(Alert alert) {
        if (!isOperational() || alert == null || alert.getId() == null || alert.getId().isBlank()) {
            return;
        }
        String alertId = alert.getId();
        boolean sentOpeningBefore = emailedAlertIdsCache.asMap().remove(alertId) != null
                || alert.getOpeningEmailSentAt() != null;
        if (!sentOpeningBefore || alert.getResolvedEmailSentAt() != null) {
            return;
        }

        List<String> recipients = resolveRecipients(alert.getZoneId());
        if (recipients.isEmpty()) {
            log.debug("No eligible email recipients for RESOLVED notification of alertId={}, zoneId={}",
                    alertId, alert.getZoneId());
            return;
        }

        String roomLabel = resolveRoomDisplay(alert.getRoomId());
        String metricLabel = resolveMetricLabel(alert);

        SimpleMailMessage mail = new SimpleMailMessage();
        mail.setFrom(fromAddress);
        mail.setTo(fromAddress);
        mail.setBcc(recipients.toArray(String[]::new));
        mail.setSubject(String.format(
                "[ĐÃ KHẮC PHỤC - RESOLVED] Sự cố tại %s đã được xử lý (%s)",
                roomLabel,
                metricLabel
        ));
        mail.setText(buildResolvedBody(alert, roomLabel, metricLabel));

        try {
            mailSender.send(mail);
        } catch (RuntimeException ex) {
            log.warn("Failed to send RESOLVED email notification for alertId={}: {}", alertId, ex.getMessage());
            return;
        }

        Instant sentAt = clock.instant();
        alert.setResolvedEmailSentAt(sentAt);
        persistEmailTimestamp(alertId, "resolvedEmailSentAt", sentAt, true);
        log.info("Sent RESOLVED email notification for alertId={} to {} recipient(s)", alertId, recipients.size());
    }

    public List<String> resolveRecipients(String zoneId) {
        if (mongoTemplate == null && userRepository == null) {
            return List.of();
        }
        String normalizedZone = (zoneId != null && !zoneId.isBlank()) ? zoneId.trim() : null;
        String cacheKey = normalizedZone != null ? normalizedZone : "__GLOBAL__";
        List<String> cached = recipientsCache.getIfPresent(cacheKey);
        if (cached != null) {
            return cached;
        }

        List<User> candidates;
        try {
            if (mongoTemplate != null) {
                Criteria eligibleCriteria = normalizedZone != null
                        ? new Criteria().orOperator(
                                Criteria.where("roles.permissions.name").is(ZoneAccessService.VIEW_ALL_ZONES_AUTHORITY),
                                Criteria.where("assignedZones").is(normalizedZone))
                        : Criteria.where("roles.permissions.name").is(ZoneAccessService.VIEW_ALL_ZONES_AUTHORITY);
                Query query = Query.query(new Criteria().andOperator(
                        Criteria.where("isActive").is(true),
                        Criteria.where("email").ne(null),
                        eligibleCriteria
                ));
                query.fields().exclude("password");
                candidates = mongoTemplate.find(query, User.class);
            } else {
                candidates = userRepository.findAll();
            }
        } catch (Exception ex) {
            log.warn("Failed to load users for alert email recipient resolution: {}", ex.getMessage());
            return List.of();
        }
        if (candidates == null || candidates.isEmpty()) {
            return List.of();
        }

        Set<String> recipients = new LinkedHashSet<>();

        for (User user : candidates) {
            if (user == null || !user.isActive()) {
                continue;
            }
            String email = user.getEmail() != null ? user.getEmail().trim() : null;
            if (email == null || email.isBlank() || !EMAIL_PATTERN.matcher(email).matches()) {
                continue;
            }

            boolean hasAllZones = hasPermission(user, ZoneAccessService.VIEW_ALL_ZONES_AUTHORITY);
            boolean hasAlertPermission = hasPermission(user, "VIEW_ALERTS")
                    || hasPermission(user, "ACKNOWLEDGE_ALERT");
            boolean isDeviceOnly = user.getRoles() != null && !user.getRoles().isEmpty()
                    && user.getRoles().stream()
                    .filter(Objects::nonNull)
                    .map(Role::getName)
                    .filter(Objects::nonNull)
                    .allMatch(r -> "DEVICE".equalsIgnoreCase(r) || "ROLE_DEVICE".equalsIgnoreCase(r));

            boolean zoneAssigned = normalizedZone != null
                    && user.getAssignedZones() != null
                    && user.getAssignedZones().stream()
                    .filter(Objects::nonNull)
                    .map(String::trim)
                    .anyMatch(normalizedZone::equals);

            if (hasAllZones || (!isDeviceOnly && hasAlertPermission && zoneAssigned)) {
                recipients.add(email);
            }
        }
        List<String> result = List.copyOf(recipients);
        recipientsCache.put(cacheKey, result);
        return result;
    }

    private void trySendOpeningEmail(Alert alert, boolean isEscalationReminder, String reason) {
        String alertId = alert.getId();
        if (emailedAlertIdsCache.getIfPresent(alertId) != null || alert.getOpeningEmailSentAt() != null) {
            return;
        }
        if (isEscalationReminder && alertRepository != null) {
            Optional<Alert> latestOpt = alertRepository.findById(alertId);
            if (latestOpt != null && latestOpt.isPresent()) {
                Alert latest = latestOpt.get();
                if (latest.getStatus() != AlertStatus.FIRING || latest.getOpeningEmailSentAt() != null) {
                    return;
                }
            }
        }

        Instant now = clock.instant();
        AlertSeverity incomingSeverity = alert.getSeverity() != null ? alert.getSeverity() : AlertSeverity.HIGH;
        String cooldownKey = resolveCooldownKey(alert);
        if (isRoomInCooldown(cooldownKey, now, incomingSeverity)) {
            log.debug("Email alert suppressed by {}m room cooldown: cooldownKey={}, alertId={}",
                    cooldownDuration.toMinutes(), cooldownKey, alertId);
            return;
        }

        List<String> recipients = resolveRecipients(alert.getZoneId());
        if (recipients.isEmpty()) {
            log.debug("No eligible email recipients found for alertId={}, zoneId={}", alertId, alert.getZoneId());
            return;
        }

        if (emailedAlertIdsCache.asMap().putIfAbsent(alertId, Boolean.TRUE) != null) {
            return;
        }

        AlertSeverity previousCooldownSev = roomCooldownSeverityCache.getIfPresent(cooldownKey);
        Instant previousCooldownTs = roomCooldownCache.getIfPresent(cooldownKey);
        boolean claimedCooldown = tryClaimRoomCooldown(cooldownKey, now, incomingSeverity);
        if (!claimedCooldown) {
            emailedAlertIdsCache.invalidate(alertId);
            log.debug("Concurrent email alert suppressed by {}m room cooldown: cooldownKey={}, alertId={}",
                    cooldownDuration.toMinutes(), cooldownKey, alertId);
            return;
        }

        String roomLabel = resolveRoomDisplay(alert.getRoomId());
        String metricLabel = resolveMetricLabel(alert);
        String prefix = isEscalationReminder ? "[LEO THANG - HIGH]" : "[KHẨN CẤP - CRITICAL]";

        SimpleMailMessage mail = new SimpleMailMessage();
        mail.setFrom(fromAddress);
        mail.setTo(fromAddress);
        mail.setBcc(recipients.toArray(String[]::new));
        mail.setSubject(String.format("%s Cảnh báo tại %s: %s", prefix, roomLabel, metricLabel));
        mail.setText(buildOpeningBody(alert, roomLabel, metricLabel, reason));

        try {
            mailSender.send(mail);
        } catch (RuntimeException ex) {
            emailedAlertIdsCache.invalidate(alertId);
            if (!cooldownDuration.isZero()) {
                if (previousCooldownTs != null) {
                    roomCooldownCache.put(cooldownKey, previousCooldownTs);
                    if (previousCooldownSev != null) {
                        roomCooldownSeverityCache.put(cooldownKey, previousCooldownSev);
                    }
                } else {
                    roomCooldownCache.asMap().remove(cooldownKey, now);
                    roomCooldownSeverityCache.invalidate(cooldownKey);
                }
            }
            log.warn("Failed to send opening alert email for alertId={}: {}", alertId, ex.getMessage());
            return;
        }

        Instant sentAt = clock.instant();
        alert.setOpeningEmailSentAt(sentAt);
        persistEmailTimestamp(alertId, "openingEmailSentAt", sentAt, false);
        log.info("Sent opening alert email ({}): alertId={}, cooldownKey={}, recipients={}",
                prefix, alertId, cooldownKey, recipients.size());
    }

    private void persistEmailTimestamp(String alertId, String fieldName, Instant sentAt, boolean isResolvedEmail) {
        try {
            if (mongoTemplate != null) {
                mongoTemplate.updateFirst(
                        Query.query(Criteria.where("_id").is(alertId).and(fieldName).is(null)),
                        new Update().set(fieldName, sentAt),
                        Alert.class
                );
                return;
            }
            if (alertRepository == null) {
                return;
            }
            for (int attempt = 0; attempt < DB_SAVE_MAX_RETRIES; attempt++) {
                Optional<Alert> storedOpt = alertRepository.findById(alertId);
                if (storedOpt == null || storedOpt.isEmpty()) {
                    return;
                }
                Alert stored = storedOpt.get();
                if (isResolvedEmail) {
                    if (stored.getResolvedEmailSentAt() != null) return;
                    stored.setResolvedEmailSentAt(sentAt);
                } else {
                    if (stored.getOpeningEmailSentAt() != null) return;
                    stored.setOpeningEmailSentAt(sentAt);
                }
                try {
                    alertRepository.save(stored);
                    return;
                } catch (OptimisticLockingFailureException ex) {
                    log.debug("Optimistic locking conflict saving {} for alertId={}, attempt={}",
                            fieldName, alertId, attempt + 1);
                }
            }
        } catch (RuntimeException ex) {
            log.warn("Email already sent, but failed to persist {} for alertId={}: {}",
                    fieldName, alertId, ex.getMessage());
        }
    }

    private boolean isOperational() {
        return enabled && mailSender != null && fromAddress != null && EMAIL_PATTERN.matcher(fromAddress).matches();
    }

    private boolean isRoomInCooldown(String cooldownKey, Instant now, AlertSeverity incomingSeverity) {
        if (cooldownDuration.isZero()) {
            return false;
        }
        Instant lastSent = roomCooldownCache.getIfPresent(cooldownKey);
        if (lastSent == null || lastSent.isAfter(now)
                || Duration.between(lastSent, now).compareTo(cooldownDuration) >= 0) {
            return false;
        }
        AlertSeverity cachedSev = roomCooldownSeverityCache.getIfPresent(cooldownKey);
        return !(incomingSeverity == AlertSeverity.CRITICAL && cachedSev != AlertSeverity.CRITICAL);
    }

    private boolean tryClaimRoomCooldown(String cooldownKey, Instant now, AlertSeverity incomingSeverity) {
        if (cooldownDuration.isZero()) {
            return true;
        }
        AtomicBoolean acquired = new AtomicBoolean(false);
        roomCooldownCache.asMap().compute(cooldownKey, (k, lastSent) -> {
            boolean active = lastSent != null && !lastSent.isAfter(now)
                    && Duration.between(lastSent, now).compareTo(cooldownDuration) < 0;
            AlertSeverity cachedSev = roomCooldownSeverityCache.getIfPresent(k);
            boolean criticalEscalationOverride = incomingSeverity == AlertSeverity.CRITICAL
                    && cachedSev != AlertSeverity.CRITICAL;
            if (active && !criticalEscalationOverride) {
                return lastSent;
            }
            acquired.set(true);
            roomCooldownSeverityCache.put(k, incomingSeverity);
            return now;
        });
        return acquired.get();
    }

    static String resolveCooldownKey(Alert alert) {
        if (alert.getRoomId() != null && !alert.getRoomId().isBlank()) {
            return "room:" + alert.getRoomId().trim();
        }
        if (alert.getDeviceId() != null && !alert.getDeviceId().isBlank()) {
            return "device:" + alert.getDeviceId().trim();
        }
        if (alert.getHardwareId() != null && !alert.getHardwareId().isBlank()) {
            return "hw:" + alert.getHardwareId().trim();
        }
        return "alert:" + alert.getId();
    }

    private boolean hasPermission(User user, String targetPermission) {
        if (user.getRoles() == null) {
            return false;
        }
        return user.getRoles().stream()
                .filter(Objects::nonNull)
                .filter(role -> role.getPermissions() != null)
                .flatMap(role -> role.getPermissions().stream())
                .filter(Objects::nonNull)
                .map(com.example.AIoTLibTQB.document.Permission::getName)
                .filter(Objects::nonNull)
                .anyMatch(targetPermission::equals);
    }

    private String resolveRoomDisplay(String roomId) {
        if (roomId == null || roomId.isBlank()) {
            return "Không xác định phòng";
        }
        if (roomRepository != null) {
            try {
                Optional<Room> roomOpt = roomRepository.findById(roomId);
                if (roomOpt != null && roomOpt.isPresent()) {
                    Room room = roomOpt.get();
                    String code = room.getCode();
                    String name = room.getName();
                    if (code != null && !code.isBlank() && name != null && !name.isBlank()) {
                        return code + " - " + name;
                    }
                    if (name != null && !name.isBlank()) {
                        return name;
                    }
                    if (code != null && !code.isBlank()) {
                        return code;
                    }
                }
            } catch (Exception ex) {
                log.debug("Unable to load room info for roomId={}: {}", roomId, ex.getMessage());
            }
        }
        return roomId;
    }

    private String resolveMetricLabel(Alert alert) {
        String metricType = AlertRuleEngine.resolveMetricType(alert);
        return switch (metricType) {
            case "NOISE_PEAK" -> "Tiếng ồn đột biến (Peak)";
            case "NOISE_AVG" -> "Độ ồn trung bình vượt ngưỡng";
            case "TEMPERATURE" -> "Nhiệt độ vượt ngưỡng";
            case "TEMPERATURE_LOW" -> "Nhiệt độ xuống dưới ngưỡng tối thiểu";
            case "HUMIDITY_HIGH" -> "Độ ẩm vượt ngưỡng tối đa";
            case "HUMIDITY_LOW" -> "Độ ẩm xuống dưới ngưỡng tối thiểu";
            case "PM2_5" -> "Bụi mịn PM2.5 vượt ngưỡng";
            case "DEVICE_OFFLINE" -> "Thiết bị mất kết nối";
            default -> alert.getType() != null ? alert.getType().name() : "Cảnh báo môi trường";
        };
    }

    private String buildOpeningBody(Alert alert, String roomLabel, String metricLabel, String reason) {
        String metricType = AlertRuleEngine.resolveMetricType(alert);
        String unit = AlertRuleEngine.resolveUnit(metricType, alert.getType());
        String measuredText = formatValue(alert.getCurrentValue(), unit, alert.getType() == AlertType.DEVICE_OFFLINE, true);
        String thresholdText = formatValue(alert.getThreshold(), unit, alert.getType() == AlertType.DEVICE_OFFLINE, false);
        String startedText = alert.getStartedAt() != null
                ? DISPLAY_TIME_FORMAT.format(alert.getStartedAt())
                : "--";

        return new StringBuilder()
                .append("HỆ THỐNG GIÁM SÁT MÔI TRƯỜNG THƯ VIỆN TẠ QUANG BỬU (AIoTLibTQB)\n")
                .append("================================================================\n")
                .append("Lý do thông báo : ").append(reason).append('\n')
                .append("Mã cảnh báo     : ").append(alert.getId()).append('\n')
                .append("Mức độ          : ").append(alert.getSeverity()).append('\n')
                .append("Loại sự cố      : ").append(metricLabel).append('\n')
                .append("Phòng           : ").append(roomLabel).append('\n')
                .append("Khu vực (Zone)  : ").append(safeText(alert.getZoneId())).append('\n')
                .append("Thiết bị        : ").append(resolveDeviceLabel(alert)).append('\n')
                .append("Giá trị đo      : ").append(measuredText).append('\n')
                .append("Ngưỡng quy định : ").append(thresholdText).append('\n')
                .append("Thời điểm       : ").append(startedText).append('\n')
                .append("Chi tiết        : ").append(safeText(alert.getMessage())).append("\n\n")
                .append("(Email được gửi tự động từ AIoTLibTQB; giới hạn tối đa 01 email mở sự cố / ")
                .append(cooldownDuration.toMinutes())
                .append(" phút / phòng để tránh làm phiền.)\n")
                .toString();
    }

    private String buildResolvedBody(Alert alert, String roomLabel, String metricLabel) {
        String startedText = alert.getStartedAt() != null ? DISPLAY_TIME_FORMAT.format(alert.getStartedAt()) : "--";
        String resolvedText = alert.getResolvedAt() != null ? DISPLAY_TIME_FORMAT.format(alert.getResolvedAt()) : "--";

        return new StringBuilder()
                .append("THÔNG BÁO KHẮC PHỤC SỰ CỐ THƯ VIỆN TẠ QUANG BỬU (AIoTLibTQB)\n")
                .append("================================================================\n")
                .append("Trạng thái      : ĐÃ KHẮC PHỤC (RESOLVED)\n")
                .append("Mã cảnh báo     : ").append(alert.getId()).append('\n')
                .append("Loại sự cố      : ").append(metricLabel).append('\n')
                .append("Mức độ ban đầu  : ").append(alert.getSeverity()).append('\n')
                .append("Phòng           : ").append(roomLabel).append('\n')
                .append("Khu vực (Zone)  : ").append(safeText(alert.getZoneId())).append('\n')
                .append("Thiết bị        : ").append(resolveDeviceLabel(alert)).append('\n')
                .append("Phát sinh lúc   : ").append(startedText).append('\n')
                .append("Khắc phục lúc   : ").append(resolvedText).append('\n')
                .append("Xử lý bởi       : ").append(safeText(alert.getResolvedBy())).append('\n')
                .append("Tiếp nhận trước : ").append(safeText(alert.getAcknowledgedBy())).append('\n')
                .append("Nội dung gốc    : ").append(safeText(alert.getMessage())).append("\n\n")
                .append("Sự cố đã trở về trạng thái an toàn / đã được đóng trên hệ thống.\n")
                .toString();
    }

    private String formatValue(Double value, String unit, boolean isOffline, boolean isMeasured) {
        if (isOffline) {
            return isMeasured ? "Mất kết nối (Offline)" : "--";
        }
        if (value == null) {
            return "--";
        }
        String formatted = String.format(Locale.US, "%.1f", value);
        return (unit != null && !unit.isBlank()) ? formatted + " " + unit : formatted;
    }

    private String resolveDeviceLabel(Alert alert) {
        String hw = alert.getHardwareId();
        String devId = alert.getDeviceId();
        if (hw != null && !hw.isBlank() && devId != null && !devId.isBlank()) {
            return hw + " (" + devId + ")";
        }
        if (hw != null && !hw.isBlank()) {
            return hw;
        }
        if (devId != null && !devId.isBlank()) {
            return devId;
        }
        return "--";
    }

    private String safeText(String val) {
        return (val != null && !val.isBlank()) ? val : "--";
    }
}
