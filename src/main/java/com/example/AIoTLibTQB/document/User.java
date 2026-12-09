package com.example.AIoTLibTQB.document;

import lombok.*;
import lombok.experimental.FieldDefaults;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.mongodb.core.index.CompoundIndex;
import org.springframework.data.mongodb.core.index.CompoundIndexes;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;

@Document(collection = "users")
@CompoundIndexes({
        @CompoundIndex(name = "idx_user_roles_name", def = "{'roles.name': 1}"),
        @CompoundIndex(name = "idx_user_active_zones", def = "{'isActive': 1, 'assignedZones': 1}")
})
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@FieldDefaults(level = AccessLevel.PRIVATE)
public class User {

    @Id
    String id;

    @Indexed(unique = true)
    String username;

    String password;
    String phone;

    @Indexed
    String email;

    @Builder.Default
    boolean isActive = true;

    @Indexed
    @CreatedDate
    Instant createdAt;

    @LastModifiedDate
    Instant updatedAt;

    Instant credentialsUpdatedAt;

    @Builder.Default
    Set<Role> roles = new HashSet<>();

    @Builder.Default
    Set<String> assignedZones = new HashSet<>();
}
