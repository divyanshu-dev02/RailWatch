package com.example.railway_congestion.controller;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

@RestController
@ConditionalOnProperty(name = "RAILCORE_API_KEY")
public class TrainStatusController {
    private final RestClient railCore;

    public TrainStatusController(@Value("${RAILCORE_API_KEY}") String key) {
        var factory = new JdkClientHttpRequestFactory(java.net.http.HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3)).build());
        factory.setReadTimeout(Duration.ofSeconds(7));
        railCore = RestClient.builder()
                .baseUrl("https://ir.railcore.tech")
                .requestFactory(factory)
                .defaultHeader("User-Agent", "RailWatch/1.0")
                .defaultHeader("X-RailCore-Key", key)
                .build();
    }

    @GetMapping("/api/train-status/{number:[0-9]{5}}")
    public ResponseEntity<?> status(@PathVariable String number) {
        try {
            var response = railCore.get().uri("/v1/trains/{number}/live", number)
                    .retrieve().body(RailCoreResponse.class);
            if (response == null || response.data() == null) {
                return unavailable();
            }
            return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofMinutes(2)).cachePublic())
                    .header("Vercel-CDN-Cache-Control", "public, s-maxage=120")
                    .body(new StatusResult(response.data(), Instant.now()));
        } catch (RestClientResponseException ex) {
            if (ex.getStatusCode().value() == 404) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("message", "No live run was found for this train."));
            }
            return unavailable();
        } catch (RestClientException ex) {
            return unavailable();
        }
    }

    @GetMapping("/api/station-board/{code:[A-Z0-9]{1,6}}")
    public ResponseEntity<?> board(@PathVariable String code) {
        try {
            var response = railCore.get().uri("/v1/stations/{code}/live?window_hours=4", code)
                    .retrieve().body(RailCoreBoardResponse.class);
            if (response == null || response.data() == null || response.data().trains() == null) {
                return boardUnavailable();
            }
            var board = response.data();
            return ResponseEntity.ok()
                    .cacheControl(CacheControl.maxAge(Duration.ofMinutes(1)).cachePublic())
                    .header("Vercel-CDN-Cache-Control", "public, s-maxage=60")
                    .body(new BoardResult(board.station_code(), board.trains(), Instant.now()));
        } catch (RestClientResponseException ex) {
            if (ex.getStatusCode().value() == 404) {
                return ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("message", "RailCore could not find a station with that code."));
            }
            if (ex.getStatusCode().value() == 429) {
                return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                        .body(Map.of("message", "The live feed has reached its request limit. Try again later."));
            }
            return boardUnavailable();
        } catch (RestClientException ex) {
            return boardUnavailable();
        }
    }

    private ResponseEntity<Map<String, String>> boardUnavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(Map.of("message", "The station board is temporarily unavailable."));
    }

    record RailCoreBoardResponse(RailCoreBoard data) {}

    record RailCoreBoard(String station_code, List<BoardTrain> trains) {}

    record BoardingCancellation(String status, Boolean fully_cancelled, String message) {}

    record BoardTrain(String train_number, String train_name, String extended_train_name, String start_date,
                      String scheduled_arrival, String scheduled_departure, String estimated_arrival,
                      String estimated_departure, Integer arrival_delay_minutes, Integer departure_delay_minutes,
                      String timing_basis, String platform_number, String platform_basis, String status,
                      String stop_type, String last_reported_at, Integer rescheduled_minutes,
                      BoardingCancellation cancellation) {}

    record BoardResult(String stationCode, List<BoardTrain> trains, Instant fetchedAt) {}

    private ResponseEntity<Map<String, String>> unavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(Map.of("message", "Live train status is temporarily unavailable."));
    }

    record RailCoreResponse(TrainStatus data) {}

    record TrainStatus(String train_number, String train_name, String status_text,
                       String current_station_name, Integer delay_minutes, String journey_date) {}

    record StatusResult(TrainStatus train, Instant fetchedAt) {}
}
