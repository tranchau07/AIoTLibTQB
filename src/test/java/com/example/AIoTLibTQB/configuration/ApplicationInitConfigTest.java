package com.example.AIoTLibTQB.configuration;

import com.example.AIoTLibTQB.document.Role;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.repository.PermissionRepository;
import com.example.AIoTLibTQB.repository.RoleRepository;
import com.example.AIoTLibTQB.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.core.env.Environment;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.HashSet;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ApplicationInitConfigTest {

    @Mock
    PasswordEncoder passwordEncoder;

    @Mock
    UserRepository userRepository;

    @Mock
    RoleRepository roleRepository;

    @Mock
    PermissionRepository permissionRepository;

    @Mock
    Environment environment;

    @Captor
    ArgumentCaptor<User> userCaptor;

    @Captor
    ArgumentCaptor<String> passwordCaptor;

    ApplicationInitConfig applicationInitConfig;

    Role adminRole;

    @BeforeEach
    void setUp() {
        applicationInitConfig = new ApplicationInitConfig(
                passwordEncoder,
                userRepository,
                roleRepository,
                permissionRepository,
                environment
        );

        adminRole = Role.builder()
                .name("ADMIN")
                .description("System Administrator")
                .permissions(new HashSet<>())
                .build();

        lenient().when(roleRepository.findById("ADMIN")).thenReturn(Optional.of(adminRole));
        lenient().when(passwordEncoder.encode(anyString())).thenAnswer(invocation -> "encoded_" + invocation.getArgument(0));
    }

    @Nested
    @DisplayName("Admin Seeding Scenarios")
    class AdminSeedingTests {

        @Test
        @DisplayName("Case 1: Khởi tạo admin với mật khẩu được cấu hình từ environment variable")
        void initAdminUser_withEnvironmentPassword_success() throws Exception {
            when(environment.getProperty("app.security.initial-admin-password", "")).thenReturn("CustomSecretPassword123!");
            when(userRepository.findByUsername("admin")).thenReturn(Optional.empty());

            applicationInitConfig.applicationRunner().run(new DefaultApplicationArguments());

            verify(userRepository).save(userCaptor.capture());
            User savedUser = userCaptor.getValue();

            assertThat(savedUser.getUsername()).isEqualTo("admin");
            assertThat(savedUser.getPassword()).isEqualTo("encoded_CustomSecretPassword123!");
            assertThat(savedUser.isActive()).isTrue();
            assertThat(savedUser.getRoles()).extracting(Role::getName).containsExactly("ADMIN");

            verify(passwordEncoder).encode("CustomSecretPassword123!");
        }

        @Test
        @DisplayName("Case 2: Khởi tạo admin không có env var trên profile dev -> sinh ngẫu nhiên 16 ký tự an toàn")
        void initAdminUser_withoutEnvPassword_devProfile_generatesRandomSecurePassword() throws Exception {
            when(environment.getProperty("app.security.initial-admin-password", "")).thenReturn("");
            when(environment.getActiveProfiles()).thenReturn(new String[]{"dev"});
            when(userRepository.findByUsername("admin")).thenReturn(Optional.empty());

            applicationInitConfig.applicationRunner().run(new DefaultApplicationArguments());

            verify(passwordEncoder).encode(passwordCaptor.capture());
            String rawGeneratedPassword = passwordCaptor.getValue();

            assertThat(rawGeneratedPassword)
                    .isNotBlank()
                    .hasSize(16)
                    .isNotEqualTo("admin");

            assertThat(rawGeneratedPassword).matches(".*[A-Z].*");
            assertThat(rawGeneratedPassword).matches(".*[a-z].*");
            assertThat(rawGeneratedPassword).matches(".*[0-9].*");
            assertThat(rawGeneratedPassword).matches(".*[!@#$%^&*\\-_=+].*");

            verify(userRepository).save(userCaptor.capture());
            User savedUser = userCaptor.getValue();
            assertThat(savedUser.getUsername()).isEqualTo("admin");
            assertThat(savedUser.getPassword()).isEqualTo("encoded_" + rawGeneratedPassword);
        }

        @Test
        @DisplayName("Case 3: Chặn khởi động (Fail-fast) trên production nếu thiếu INITIAL_ADMIN_PASSWORD")
        void initAdminUser_withoutEnvPassword_prodProfile_throwsIllegalStateException() {
            when(environment.getProperty("app.security.initial-admin-password", "")).thenReturn("");
            when(environment.getActiveProfiles()).thenReturn(new String[]{"prod"});
            when(userRepository.findByUsername("admin")).thenReturn(Optional.empty());

            assertThatThrownBy(() -> applicationInitConfig.applicationRunner().run(new DefaultApplicationArguments()))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("CRITICAL SECURITY ERROR")
                    .hasMessageContaining("INITIAL_ADMIN_PASSWORD must be configured in production profile");

            verify(userRepository, never()).save(any(User.class));
        }

        @Test
        @DisplayName("Case 3b: Profile rỗng (fail-closed) thiếu INITIAL_ADMIN_PASSWORD -> cũng chặn khởi động")
        void initAdminUser_emptyProfile_withoutEnvPassword_throwsIllegalStateException() {
            when(environment.getProperty("app.security.initial-admin-password", "")).thenReturn("");
            when(environment.getActiveProfiles()).thenReturn(new String[0]);
            when(userRepository.findByUsername("admin")).thenReturn(Optional.empty());

            assertThatThrownBy(() -> applicationInitConfig.applicationRunner().run(new DefaultApplicationArguments()))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("CRITICAL SECURITY ERROR");

            verify(userRepository, never()).save(any(User.class));
        }

        @Test
        @DisplayName("Case 4: User admin đã tồn tại -> chỉ đồng bộ role, không ghi đè mật khẩu")
        void initAdminUser_existingAdmin_syncsRolesWithoutModifyingPassword() throws Exception {
            User existingAdmin = User.builder()
                    .username("admin")
                    .password("existing_encoded_hash")
                    .isActive(true)
                    .roles(new HashSet<>())
                    .build();

            when(userRepository.findByUsername("admin")).thenReturn(Optional.of(existingAdmin));

            applicationInitConfig.applicationRunner().run(new DefaultApplicationArguments());

            verify(userRepository).save(existingAdmin);
            assertThat(existingAdmin.getPassword()).isEqualTo("existing_encoded_hash");
            assertThat(existingAdmin.getRoles()).contains(adminRole);

            verify(passwordEncoder, never()).encode(anyString());
        }
    }

    @Test
    @DisplayName("QA-01: Seed phân quyền mới (VIEW_ALL_ZONES, EDIT_FURNITURE, LIBRARIAN MANAGE_ZONES, USER READ_SENSOR_DATA) và sync users")
    void seedDefaultRoles_grantsExpectedPermissionsAndSyncsUsers() throws Exception {
        com.example.AIoTLibTQB.service.RoleService roleService = mock(com.example.AIoTLibTQB.service.RoleService.class);
        ApplicationInitConfig configWithSync = new ApplicationInitConfig(
                passwordEncoder,
                userRepository,
                roleRepository,
                permissionRepository,
                environment,
                roleService
        );
        java.util.List<com.example.AIoTLibTQB.document.Permission> savedPerms = new java.util.ArrayList<>();
        when(permissionRepository.findAll()).thenAnswer(inv -> savedPerms);
        when(permissionRepository.save(any())).thenAnswer(inv -> {
            com.example.AIoTLibTQB.document.Permission p = inv.getArgument(0);
            savedPerms.add(p);
            return p;
        });
        when(roleRepository.findById(anyString())).thenAnswer(inv -> {
            String roleName = inv.getArgument(0);
            if ("ADMIN".equals(roleName)) {
                return Optional.of(adminRole);
            }
            return Optional.empty();
        });
        when(roleRepository.save(any(Role.class))).thenAnswer(inv -> inv.getArgument(0));
        when(environment.getProperty("app.security.initial-admin-password", "")).thenReturn("StrongPass123!");
        when(userRepository.findByUsername("admin")).thenReturn(Optional.empty());

        configWithSync.applicationRunner().run(new DefaultApplicationArguments());

        ArgumentCaptor<Role> savedRoleCaptor = ArgumentCaptor.forClass(Role.class);
        verify(roleRepository, times(7)).save(savedRoleCaptor.capture());

        java.util.Map<String, java.util.Set<String>> permsByRole = new java.util.HashMap<>();
        for (Role r : savedRoleCaptor.getAllValues()) {
            permsByRole.put(
                    r.getName(),
                    r.getPermissions().stream().map(com.example.AIoTLibTQB.document.Permission::getName).collect(java.util.stream.Collectors.toSet())
            );
        }

        assertThat(permsByRole.get("ADMIN")).contains("VIEW_ALL_ZONES", "EDIT_FURNITURE", "MANAGE_ROLES", "MANAGE_USERS");
        assertThat(permsByRole.get("LIBRARIAN")).contains("VIEW_ALL_ZONES", "MANAGE_ZONES", "EDIT_FURNITURE");
        assertThat(permsByRole.get("MAINTENANCE")).contains("EDIT_FURNITURE").doesNotContain("VIEW_ALL_ZONES", "READ_SENSOR_DETAIL");
        assertThat(permsByRole.get("ZONE_MANAGER")).doesNotContain("VIEW_ALL_ZONES", "EDIT_FURNITURE");
        assertThat(permsByRole.get("USER")).containsExactlyInAnyOrder("READ_SENSOR_DATA", "VIEW_ZONE_SUMMARY");
        verify(roleService, times(7)).syncRoleInUsers(any(Role.class));
    }

    @Test
    @DisplayName("Prod syncExistingRoles=false giữ nguyên role và admin hiện có trong DB")
    void seedRoles_syncExistingRolesFalse_preservesExistingCustomizations() throws Exception {
        com.example.AIoTLibTQB.service.RoleService roleService = mock(com.example.AIoTLibTQB.service.RoleService.class);
        ApplicationInitConfig prodConfig = new ApplicationInitConfig(
                passwordEncoder,
                userRepository,
                roleRepository,
                permissionRepository,
                environment,
                roleService,
                false
        );

        Role customUserRole = Role.builder()
                .name("USER")
                .description("Custom")
                .permissions(new HashSet<>())
                .build();
        when(roleRepository.findById(anyString())).thenAnswer(inv -> {
            String name = inv.getArgument(0);
            if ("ADMIN".equals(name)) return Optional.of(adminRole);
            if ("USER".equals(name)) return Optional.of(customUserRole);
            return Optional.empty();
        });
        when(roleRepository.save(any(Role.class))).thenAnswer(inv -> inv.getArgument(0));
        User existingAdmin = User.builder().username("admin").password("hash").roles(new HashSet<>(Set.of(adminRole))).build();
        when(userRepository.findByUsername("admin")).thenReturn(Optional.of(existingAdmin));

        prodConfig.applicationRunner().run(new DefaultApplicationArguments());

        verify(roleService, never()).syncRoleInUsers(eq(customUserRole));
        verify(userRepository, never()).save(existingAdmin);
    }
}
