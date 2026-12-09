package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.document.Permission;
import com.example.AIoTLibTQB.document.Role;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.repository.PermissionRepository;
import com.example.AIoTLibTQB.repository.RoleRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import com.example.AIoTLibTQB.service.RoleService;
import lombok.AccessLevel;
import lombok.experimental.FieldDefaults;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.security.SecureRandom;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Slf4j
@Configuration
@FieldDefaults(level = AccessLevel.PRIVATE, makeFinal = true)
public class ApplicationInitConfig {

    PasswordEncoder      passwordEncoder;
    UserRepository       userRepository;
    RoleRepository       roleRepository;
    PermissionRepository permissionRepository;
    Environment          environment;
    RoleService          roleService;
    boolean              syncExistingRoles;

    public ApplicationInitConfig(
            PasswordEncoder passwordEncoder,
            UserRepository userRepository,
            RoleRepository roleRepository,
            PermissionRepository permissionRepository,
            Environment environment) {
        this(passwordEncoder, userRepository, roleRepository, permissionRepository, environment, null, true);
    }

    public ApplicationInitConfig(
            PasswordEncoder passwordEncoder,
            UserRepository userRepository,
            RoleRepository roleRepository,
            PermissionRepository permissionRepository,
            Environment environment,
            RoleService roleService) {
        this(passwordEncoder, userRepository, roleRepository, permissionRepository, environment, roleService, true);
    }

    @Autowired
    public ApplicationInitConfig(
            PasswordEncoder passwordEncoder,
            UserRepository userRepository,
            RoleRepository roleRepository,
            PermissionRepository permissionRepository,
            Environment environment,
            @Autowired(required = false) RoleService roleService,
            @Value("${app.seed.sync-existing-roles:true}") boolean syncExistingRoles) {
        this.passwordEncoder = passwordEncoder;
        this.userRepository = userRepository;
        this.roleRepository = roleRepository;
        this.permissionRepository = permissionRepository;
        this.environment = environment;
        this.roleService = roleService;
        this.syncExistingRoles = syncExistingRoles;
    }

    @Bean
    ApplicationRunner applicationRunner() {
        return args -> {

            record PermDef(String name, String description) {}

            PermDef[] permDefs = {

                new PermDef("READ_SENSOR_DATA",
                        "Xem dữ liệu sensor (latest value, summary dashboard)"),
                new PermDef("READ_SENSOR_DETAIL",
                        "Xem raw data đầy đủ, query lịch sử với resolution cao"),
                new PermDef("WRITE_SENSOR_DATA",
                        "Ghi telemetry data — chỉ dành cho IoT device (ESP32-S3)"),

                new PermDef("VIEW_ALERTS",
                        "Xem danh sách cảnh báo hiện tại và lịch sử"),
                new PermDef("ACKNOWLEDGE_ALERT",
                        "Xác nhận đã biết/đang xử lý một cảnh báo"),
                new PermDef("MANAGE_ALERT_CONFIG",
                        "Cấu hình ngưỡng cảnh báo: threshold, cooldown, severity"),

                new PermDef("MANAGE_DEVICES",
                        "Đăng ký, cấu hình, thu hồi API key của thiết bị IoT"),
                new PermDef("VIEW_DEVICE_STATUS",
                        "Xem trạng thái online/offline, RSSI, firmware version"),

                new PermDef("MANAGE_ZONES",
                        "Tạo, sửa, xóa zone (phòng/khu vực) và gán node vào zone"),
                new PermDef("VIEW_ZONE_SUMMARY",
                        "Xem dashboard tóm tắt toàn zone"),

                new PermDef("GENERATE_REPORT",
                        "Xuất báo cáo định kỳ dạng PDF/CSV theo chuẩn TCVN 8681"),
                new PermDef("VIEW_ANALYTICS",
                        "Xem biểu đồ trend, phân tích thống kê, VTT Mould Index history"),

                new PermDef("MANAGE_USERS",
                        "Tạo/sửa/xóa tài khoản người dùng"),
                new PermDef("MANAGE_ROLES",
                        "Tạo/sửa/xóa role và permission — chỉ ADMIN"),
                new PermDef("VIEW_ALL_ZONES",
                        "Xem dữ liệu và cảnh báo trên toàn bộ các phân khu"),
                new PermDef("EDIT_FURNITURE",
                        "Chỉnh sửa bố trí nội thất 1:100 trong phòng đọc"),
            };

            for (PermDef def : permDefs) {
                if (!permissionRepository.existsById(def.name())) {
                    permissionRepository.save(
                            Permission.builder()
                                    .name(def.name())
                                    .description(def.description())
                                    .build());
                    log.info("Seeded permission: {}", def.name());
                }
            }

            Map<String, Permission> allPerms = permissionRepository.findAll()
                    .stream()
                    .collect(Collectors.toMap(Permission::getName, Function.identity()));

            Function<String[], Set<Permission>> permsOf = names ->
                    Arrays.stream(names)
                            .map(allPerms::get)
                            .filter(Objects::nonNull)
                            .collect(Collectors.toSet());

            record RoleDef(String name, String description, String[] permissions) {}

            RoleDef[] roleDefs = {

                new RoleDef("ADMIN", "Quản trị hệ thống toàn quyền (IT/DevOps)",
                        new String[]{
                            "READ_SENSOR_DATA", "READ_SENSOR_DETAIL", "WRITE_SENSOR_DATA",
                            "VIEW_ALERTS", "ACKNOWLEDGE_ALERT", "MANAGE_ALERT_CONFIG",
                            "MANAGE_DEVICES", "VIEW_DEVICE_STATUS",
                            "MANAGE_ZONES", "VIEW_ZONE_SUMMARY",
                            "GENERATE_REPORT", "VIEW_ANALYTICS",
                            "MANAGE_USERS", "MANAGE_ROLES",
                            "VIEW_ALL_ZONES", "EDIT_FURNITURE"
                        }),

                new RoleDef("LIBRARIAN",
                        "Thủ thư chính: xem tất cả zone, cấu hình ngưỡng, quản lý phòng và thiết bị",
                        new String[]{
                            "READ_SENSOR_DATA", "READ_SENSOR_DETAIL",
                            "VIEW_ALERTS", "ACKNOWLEDGE_ALERT", "MANAGE_ALERT_CONFIG",
                            "MANAGE_DEVICES", "VIEW_DEVICE_STATUS",
                            "MANAGE_ZONES", "VIEW_ZONE_SUMMARY",
                            "GENERATE_REPORT", "VIEW_ANALYTICS",
                            "VIEW_ALL_ZONES", "EDIT_FURNITURE"
                        }),

                new RoleDef("ZONE_MANAGER",
                        "Thủ thư phụ trách phân khu: xem data và cảnh báo của zone mình",
                        new String[]{
                            "READ_SENSOR_DATA", "READ_SENSOR_DETAIL",
                            "VIEW_ALERTS", "ACKNOWLEDGE_ALERT",
                            "VIEW_DEVICE_STATUS",
                            "VIEW_ZONE_SUMMARY",
                            "GENERATE_REPORT", "VIEW_ANALYTICS"
                        }),

                new RoleDef("MAINTENANCE",
                        "Kỹ thuật viên: xem + acknowledge cảnh báo, sửa nội thất, không xem raw data",
                        new String[]{
                            "READ_SENSOR_DATA",
                            "VIEW_ALERTS", "ACKNOWLEDGE_ALERT",
                            "VIEW_DEVICE_STATUS",
                            "VIEW_ZONE_SUMMARY",
                            "VIEW_ANALYTICS",
                            "EDIT_FURNITURE"
                        }),

                new RoleDef("VIEWER",
                        "Read-only: xem dashboard tóm tắt công khai và cảnh báo thuộc zone được gán",
                        new String[]{
                            "READ_SENSOR_DATA",
                            "VIEW_ALERTS",
                            "VIEW_ZONE_SUMMARY"
                        }),

                new RoleDef("USER",
                        "Người dùng web thông thường: xem tổng quan và bản đồ phòng",
                        new String[]{
                            "READ_SENSOR_DATA",
                            "VIEW_ZONE_SUMMARY"
                        }),

                new RoleDef("DEVICE",
                        "ESP32-S3 IoT Node: chỉ được ghi sensor data, không đọc",
                        new String[]{
                            "WRITE_SENSOR_DATA"
                        }),
            };

            for (RoleDef def : roleDefs) {
                Set<Permission> perms = permsOf.apply(def.permissions());
                Optional<Role> existingOpt = roleRepository.findById(def.name());
                if (existingOpt.isPresent() && !syncExistingRoles) {
                    continue;
                }
                boolean isNewRole = existingOpt.isEmpty();
                Role role = existingOpt
                        .map(existing -> {
                            existing.setDescription(def.description());
                            existing.setPermissions(new HashSet<>(perms));
                            return existing;
                        })
                        .orElseGet(() -> Role.builder()
                                .name(def.name())
                                .description(def.description())
                                .permissions(perms)
                                .build());
                Role savedRole = roleRepository.save(role);
                Role targetToSync = savedRole != null ? savedRole : role;
                if (roleService != null && (syncExistingRoles || isNewRole)) {
                    roleService.syncRoleInUsers(targetToSync);
                }
                log.info("Synchronized role: {} ({} permissions)", def.name(), role.getPermissions().size());
            }

            Role adminRole = roleRepository.findById("ADMIN")
                    .orElseThrow(() -> new RuntimeException("ADMIN role not found after seeding"));

            userRepository.findByUsername("admin").ifPresentOrElse(
                    adminUser -> {
                        if (syncExistingRoles || adminUser.getRoles() == null || adminUser.getRoles().isEmpty()) {
                            adminUser.setRoles(new HashSet<>(Set.of(adminRole)));
                            userRepository.save(adminUser);
                            log.info("Synchronized admin user with updated ADMIN role & permissions");
                        }
                    },
                    () -> {
                        String configuredPassword = environment != null
                                ? environment.getProperty("app.security.initial-admin-password", "").trim()
                                : "";
                        if (configuredPassword.isEmpty()) {
                            String envVar = System.getenv("INITIAL_ADMIN_PASSWORD");
                            if (envVar != null && !envVar.trim().isEmpty()) {
                                configuredPassword = envVar.trim();
                            }
                        }

                        if (!configuredPassword.isEmpty()) {
                            String[] activeProfiles = environment != null ? environment.getActiveProfiles() : null;
                            boolean isTestProfile = activeProfiles != null && Arrays.stream(activeProfiles)
                                    .anyMatch(p -> p.equalsIgnoreCase("test"));
                            if (!isTestProfile && configuredPassword.toUpperCase().contains("CHANGE_ME")) {
                                throw new IllegalStateException("CRITICAL SECURITY ERROR: INITIAL_ADMIN_PASSWORD must not contain placeholder CHANGE_ME!");
                            }
                            User adminUser = User.builder()
                                    .username("admin")
                                    .password(passwordEncoder.encode(configuredPassword))
                                    .isActive(true)
                                    .roles(new HashSet<>(Set.of(adminRole)))
                                    .build();
                            userRepository.save(adminUser);
                            log.info("Admin account 'admin' initialized successfully via environment configuration.");
                        } else {
                            boolean isDevOrLocal = environment != null && Arrays.stream(environment.getActiveProfiles())
                                    .anyMatch(p -> p.equalsIgnoreCase("dev") || p.equalsIgnoreCase("local") || p.equalsIgnoreCase("test"));

                            if (!isDevOrLocal) {
                                log.error("=================================================================================");
                                log.error(" [CRITICAL SECURITY VIOLATION] INITIAL_ADMIN_PASSWORD is required in production!");
                                log.error(" Application startup aborted to prevent unauthorized access.");
                                log.error("=================================================================================");
                                throw new IllegalStateException("CRITICAL SECURITY ERROR: INITIAL_ADMIN_PASSWORD must be configured in production profile!");
                            }

                            String generatedPassword = generateSecurePassword(16);
                            User adminUser = User.builder()
                                    .username("admin")
                                    .password(passwordEncoder.encode(generatedPassword))
                                    .isActive(true)
                                    .roles(new HashSet<>(Set.of(adminRole)))
                                    .build();
                            userRepository.save(adminUser);
                            log.warn("================================================================================");
                            log.warn(" [SECURITY WARNING] No INITIAL_ADMIN_PASSWORD provided for local/dev environment!");
                            log.warn(" A temporary admin account has been created:");
                            log.warn("   Username: admin");
                            log.warn("   Password: {}", generatedPassword);
                            log.warn(" Please change this password immediately after login or set INITIAL_ADMIN_PASSWORD.");
                            log.warn("================================================================================");
                        }
                    }
            );
        };
    }

    private static final String UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    private static final String LOWER = "abcdefghijklmnopqrstuvwxyz";
    private static final String DIGITS = "0123456789";
    private static final String SPECIAL = "!@#$%^&*-_=+";
    private static final String ALL_CHARS = UPPER + LOWER + DIGITS + SPECIAL;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private String generateSecurePassword(int length) {
        if (length < 16) {
            length = 16;
        }
        List<Character> chars = new ArrayList<>(length);
        chars.add(UPPER.charAt(SECURE_RANDOM.nextInt(UPPER.length())));
        chars.add(LOWER.charAt(SECURE_RANDOM.nextInt(LOWER.length())));
        chars.add(DIGITS.charAt(SECURE_RANDOM.nextInt(DIGITS.length())));
        chars.add(SPECIAL.charAt(SECURE_RANDOM.nextInt(SPECIAL.length())));

        for (int i = 4; i < length; i++) {
            chars.add(ALL_CHARS.charAt(SECURE_RANDOM.nextInt(ALL_CHARS.length())));
        }
        Collections.shuffle(chars, SECURE_RANDOM);

        StringBuilder sb = new StringBuilder(length);
        for (char c : chars) {
            sb.append(c);
        }
        return sb.toString();
    }
}
