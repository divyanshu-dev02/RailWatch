package com.example.railway_congestion.service;

import com.example.railway_congestion.dto.TrendPoint;
import com.example.railway_congestion.dto.StationPassengerTotal;
import com.example.railway_congestion.dto.StationSnapshot;
import com.example.railway_congestion.model.Station;
import com.example.railway_congestion.repository.ReservationRepository;
import com.example.railway_congestion.repository.StationRepository;
import com.example.railway_congestion.repository.TrainRepository;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class CongestionServiceTest {
    private final ReservationRepository reservationRepository = mock(ReservationRepository.class);
    private final TrainRepository trainRepository = mock(TrainRepository.class);
    private final StationRepository stationRepository = mock(StationRepository.class);
    private final CongestionService service = new CongestionService(
            reservationRepository, trainRepository, stationRepository);

    @Test
    void dashboardExcludesMissingStationsAndKeepsRecordedZeroes() {
        String date = "2026-04-29";
        when(reservationRepository.getStationPassengerTotals(date))
                .thenReturn(List.of(new StationPassengerTotal(7, 0), new StationPassengerTotal(8, 1700)));
        when(stationRepository.findAllById(java.util.Set.of(7, 8)))
                .thenReturn(List.of(new Station(7, "Jaipur", "Jaipur"), new Station(8, "Ajmer", "Ajmer")));

        var dashboard = service.getDashboard(date);

        assertThat(dashboard.stations()).extracting(StationSnapshot::stationId).containsExactly(7, 8);
        assertThat(dashboard.totalPassengers()).isEqualTo(1700);
        assertThat(dashboard.lowStations()).isEqualTo(1);
        assertThat(dashboard.highStations()).isEqualTo(1);
        verify(reservationRepository, never()).getTotalPassengersByStationAndDate(anyInt(), anyString());
    }

    @Test
    void dashboardKeepsEarlierTrendWhenTheSelectedDayHasNoRecords() {
        String date = "2026-04-29";
        var trend = List.of(new TrendPoint("2026-04-28", 125));
        when(reservationRepository.getPassengerTrendForAllStations("2026-04-23", date)).thenReturn(trend);

        var dashboard = service.getDashboard(date);

        assertThat(dashboard.stations()).isEmpty();
        assertThat(dashboard.lowStations()).isZero();
        assertThat(dashboard.totalPassengers()).isZero();
        assertThat(dashboard.trend()).isEqualTo(trend);
        verifyNoInteractions(stationRepository);
    }

    @Test
    void stationHistoryOnlyReturnsTheRequestedStationsTrend() {
        int stationId = 7;
        List<TrendPoint> expected = List.of(new TrendPoint("2026-04-27", 125));
        when(stationRepository.findById(stationId)).thenReturn(Optional.of(new Station(stationId, "Jaipur", "Jaipur")));
        when(reservationRepository.getPassengerTrend(stationId, "2026-04-27", "2026-04-29"))
                .thenReturn(expected);

        List<TrendPoint> actual = service.getStationHistory(stationId, "2026-04-27", "2026-04-29");

        assertThat(actual).isEqualTo(expected);
        verify(reservationRepository).getPassengerTrend(stationId, "2026-04-27", "2026-04-29");
        verifyNoMoreInteractions(reservationRepository);
    }

    @Test
    void stationHistoryReturnsNullForUnknownStationWithoutQueryingReservations() {
        int stationId = 99;
        when(stationRepository.findById(stationId)).thenReturn(Optional.empty());

        assertThat(service.getStationHistory(stationId, "2026-04-27", "2026-04-29")).isNull();

        verifyNoInteractions(reservationRepository);
    }

    @Test
    void congestionUsesStationCapacityForOperationalClassification() {
        assertThat(service.calculateCongestionLevel(4000, 10000)).isEqualTo("LOW");
        assertThat(service.calculateCongestionLevel(6500, 10000)).isEqualTo("MEDIUM");
        assertThat(service.calculateCongestionLevel(8500, 10000)).isEqualTo("HIGH");
    }
}
