package com.example.railway_congestion.controller;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HexFormat;
import java.util.List;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.annotation.PreDestroy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/journey-history")
public class JourneyHistoryController {
    private static final String DEVICE_KEY = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
    private final String databaseUrl;
    private HikariDataSource pool;
    private JdbcTemplate history;

    public JourneyHistoryController(@Value("${JOURNEY_DATABASE_URL:${JOURNEY_DATABASE_DATABASE_URL:${JOURNEY_DATABASE_DATABASE_URL_UNPOOLED:}}}") String databaseUrl) {
        this.databaseUrl = databaseUrl;
    }

    @GetMapping
    public ResponseEntity<?> list(@RequestHeader("X-RailWatch-Device") @Pattern(regexp = DEVICE_KEY) String device) {
        String owner = owner(device);
        try {
            List<Observation> entries = database().query("""
                    SELECT train_number, station_code, run_date, observed_at, delay_minutes, platform, status
                    FROM journey_observation
                    WHERE owner = ?
                    ORDER BY observed_at DESC, train_number, station_code
                    LIMIT 200
                    """, (row, index) -> new Observation(row.getString("train_number"), row.getString("station_code"),
                    row.getObject("run_date", LocalDate.class), row.getTimestamp("observed_at").toInstant(),
                    row.getObject("delay_minutes", Integer.class), row.getString("platform"), row.getString("status")), owner);
            var delays = entries.stream().map(Observation::delayMinutes).filter(java.util.Objects::nonNull)
                    .mapToInt(Integer::intValue).summaryStatistics();
            Long averageDelay = delays.getCount() == 0 ? null : Math.round(delays.getAverage());
            long journeys = entries.stream().map(entry -> List.of(entry.trainNumber(), entry.stationCode(), entry.runDate()))
                    .distinct().count();
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .body(new History(entries, journeys, delays.getCount(), averageDelay));
        } catch (DataAccessException | IllegalStateException ex) {
            return unavailable();
        }
    }

    @PostMapping
    public ResponseEntity<?> record(@RequestHeader("X-RailWatch-Device") @Pattern(regexp = DEVICE_KEY) String device,
                                    @Valid @RequestBody ObservationBatch batch) {
        String owner = owner(device);
        Instant now = Instant.now();
        if (batch.observations().stream().anyMatch(entry -> entry.observedAt().isAfter(now.plusSeconds(60))
                || entry.observedAt().isBefore(now.minus(Duration.ofHours(24))))) {
            return ResponseEntity.badRequest().body(java.util.Map.of("message", "Only checks from the last 24 hours can be saved."));
        }
        try {
            JdbcTemplate jdbc = database();
            jdbc.batchUpdate("""
                    INSERT INTO journey_observation
                    (owner, train_number, station_code, run_date, observed_at, delay_minutes, platform, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """, batch.observations().stream().map(entry -> new Object[] {owner, entry.trainNumber(),
                    entry.stationCode(), entry.runDate(), Timestamp.from(entry.observedAt()), entry.delayMinutes(),
                    entry.platform(), entry.status()}).toList());
            jdbc.update("""
                    DELETE FROM journey_observation WHERE owner = ? AND observed_at < (
                        SELECT observed_at FROM journey_observation WHERE owner = ?
                        ORDER BY observed_at DESC OFFSET 199 LIMIT 1
                    )
                    """, owner, owner);
            return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
        } catch (DataAccessException | IllegalStateException ex) {
            return unavailable();
        }
    }

    private static ResponseEntity<?> unavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).cacheControl(CacheControl.noStore())
                .body(java.util.Map.of("message", "Journey history storage is temporarily unavailable."));
    }

    private synchronized JdbcTemplate database() {
        if (history != null) return history;
        if (databaseUrl.isBlank()) throw new IllegalStateException("Journey database is not configured");
        if (pool == null) {
            URI uri = URI.create(databaseUrl);
            if (uri.getHost() == null || uri.getUserInfo() == null) {
                throw new IllegalStateException("Journey database URL must be a PostgreSQL connection URI");
            }
            String[] credentials = uri.getUserInfo().split(":", 2);
            if (credentials.length != 2) throw new IllegalStateException("Journey database credentials are missing");
            var config = new HikariConfig();
            int port = uri.getPort() < 0 ? 5432 : uri.getPort();
            config.setJdbcUrl("jdbc:postgresql://" + uri.getHost() + ":" + port + uri.getPath()
                    + "?sslmode=require&connectTimeout=5&socketTimeout=8");
            config.setUsername(credentials[0]);
            config.setPassword(credentials[1]);
            config.setMaximumPoolSize(3);
            config.setMinimumIdle(0);
            config.setConnectionTimeout(6000);
            config.setInitializationFailTimeout(-1);
            pool = new HikariDataSource(config);
        }
        var jdbc = new JdbcTemplate(pool);
        jdbc.execute("""
                CREATE TABLE IF NOT EXISTS journey_observation (
                    owner char(64) NOT NULL,
                    train_number varchar(5) NOT NULL,
                    station_code varchar(6) NOT NULL,
                    run_date date NOT NULL,
                    observed_at timestamptz NOT NULL,
                    delay_minutes integer,
                    platform varchar(16),
                    status varchar(32),
                    PRIMARY KEY (owner, observed_at, train_number, station_code, run_date)
                )
                """);
        history = jdbc;
        return history;
    }

    private static String owner(String device) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(device.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    @PreDestroy
    void close() {
        if (pool != null) pool.close();
    }

    record ObservationBatch(@NotNull @Size(min = 1, max = 12) List<@NotNull @Valid Observation> observations) {}

    record Observation(@NotNull @Pattern(regexp = "[0-9]{5}") String trainNumber,
                       @NotNull @Pattern(regexp = "[A-Z0-9]{1,6}") String stationCode,
                       @NotNull LocalDate runDate,
                       @NotNull Instant observedAt,
                       Integer delayMinutes,
                       @Size(max = 16) String platform,
                       @Size(max = 32) String status) {}

    record History(List<Observation> entries, long trackedJourneys, long reportedDelays, Long averageDelayMinutes) {}
}
