package com.example.AIoTLibTQB.mapper;

import com.example.AIoTLibTQB.document.Role;
import com.example.AIoTLibTQB.document.User;
import com.example.AIoTLibTQB.dto.response.UserResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class UserMapperTest {

    private UserMapper userMapper;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        PermissionMapperImpl permissionMapper = new PermissionMapperImpl();
        RoleMapperImpl roleMapper = new RoleMapperImpl();
        ReflectionTestUtils.setField(roleMapper, "permissionMapper", permissionMapper);

        UserMapperImpl impl = new UserMapperImpl();
        ReflectionTestUtils.setField(impl, "roleMapper", roleMapper);
        userMapper = impl;
    }

    @Test
    @DisplayName("toUserResponse ánh xạ chính xác User.isActive=true sang UserResponse.isActive() và JSON 'active':true")
    void toUserResponse_activeUser_mapsIsActiveTrue() throws Exception {
        User admin = User.builder()
                .id("u-admin")
                .username("admin")
                .isActive(true)
                .roles(Set.of(Role.builder().name("ADMIN").permissions(Set.of()).build()))
                .assignedZones(Set.of())
                .build();

        UserResponse response = userMapper.toUserResponse(admin);
        assertThat(response.isActive()).isTrue();

        String json = objectMapper.writeValueAsString(response);
        assertThat(json).contains("\"active\":true");
    }

    @Test
    @DisplayName("toUserResponse và toUserResponses giữ nguyên isActive=false cho tài khoản bị khóa")
    void toUserResponse_inactiveUser_mapsIsActiveFalse() {
        User activeUser = User.builder().id("u-1").username("user1").isActive(true).build();
        User lockedUser = User.builder().id("u-2").username("user2").isActive(false).build();

        List<UserResponse> mapped = userMapper.toUserResponses(List.of(activeUser, lockedUser));
        assertThat(mapped).hasSize(2);
        assertThat(mapped.get(0).isActive()).isTrue();
        assertThat(mapped.get(1).isActive()).isFalse();
    }
}
