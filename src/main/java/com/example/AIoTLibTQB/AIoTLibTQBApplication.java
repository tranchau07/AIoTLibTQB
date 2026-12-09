package com.example.AIoTLibTQB;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.mongodb.config.EnableMongoAuditing;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@EnableAsync
@EnableMongoAuditing
public class AIoTLibTQBApplication {
    public static void main(String[] args) {
        SpringApplication.run(AIoTLibTQBApplication.class, args);
    }
}
