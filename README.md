# Monitor zmiennych procesowych (Node.js + Express + Socket.io)

Aplikacja webowa symulująca zbieranie, walidację oraz podgląd na żywo trzech zmiennych liczbowych (`Temperatura`, `Ciśnienie`, `Prędkość linii`) z wielu stanowisk operatorskich oraz centralnego dashboardu.

---

## 1. Podgląd działania

### Panel nadzorczy (`/dashboard`)

Prezentuje aktualne wartości wszystkich trzech zmiennych, dwuosiowy wykres liniowy aktualizowany na żywo oraz historię ostatnich zmian.

<div align="center">

![Panel nadzorczy Dashboard](docs/images/zdjecie1.png)

![Dziennik historii zmian na Dashboardzie](docs/images/zdjecie1uzupelnienie.png)

</div>

### Widok stanowiska operatorskiego (`/stacja/:nrstacji`)

Każda zmienna posiada niezależny formularz z walidacją zakresu oraz informacją zwrotną po zapisie w bazie danych.

<div align="center">

![Panel operatorski stanowiska ST-01](docs/images/zdjecie2stanowisko.png)

</div>

### Synchronizacja w czasie rzeczywistym

Zmiana zatwierdzona na jednym stanowisku natychmiast aktualizuje wartości na pozostałych otwartych kartach oraz na wykresie głównym bez przeładowania strony.

<div align="center">

![Synchronizacja danych między stanowiskiem a dashboardem](docs/images/zdjecie3synchronizacja.png)

</div>

---

## 2. Uruchomienie lokalne

Projekt nie wymaga instalacji zewnętrznej bazy danych ani ręcznej konfiguracji. Plik bazy SQLite (`data/process.sqlite`) tworzy się i inicjalizuje automatycznie przy pierwszym uruchomieniu.

Wymagania: **Node.js 18.0.0 lub nowszy**.

```bash
npm install
npm start
```

Dostępne adresy po uruchomieniu serwera:

* **Dashboard:** http://localhost:3000/dashboard (adres `/` przekierowuje tutaj automatycznie)
* **Stanowiska operatorskie:** http://localhost:3000/stacja/ST-01, http://localhost:3000/stacja/ST-02, http://localhost:3000/stacja/ST-03 (identyfikator o długości 1–20 znaków ASCII: litery, cyfry, myślnik lub podkreślenie; małe litery są przekierowywane na adres z wielkimi literami)
* **Aktualny stan w formacie JSON:** http://localhost:3000/api/state

`GET /` zwraca przekierowanie `302` do `/dashboard`; `/dashboard`, kanoniczny poprawny adres `/stacja/:nrstacji` i `/api/state` zwracają `200`. Poprawne małe litery w identyfikatorze stacji są przekierowywane kodem `302` na adres z wielkimi literami. Nieprawidłowy identyfikator lub błędny format ścieżki `/stacja/...` zwraca `400`, a nieznana ścieżka zwraca `404`. Endpoint JSON udostępnia obiekty `currentState`, `history` i `variablesConfig`.

---

## 3. Wybory technologiczne i wnioski z wdrożenia

Głównym założeniem projektu była spójność danych między wszystkimi otwartymi widokami w czasie rzeczywistym. Niezależnie od tego, czy otwarty jest sam `/dashboard`, czy obok siebie działa kilka kart różnych stanowisk, zmiana na jednym ekranie musi od razu pojawić się na pozostałych.

### Dobór narzędzi

* **Node.js + Express.js:** Express był narzucony w treści zadania jako nowe dla mnie środowisko. Wykorzystałem go jako lekką warstwę HTTP do obsługi routingu widoków (`/dashboard`, `/stacja/:nrstacji`), serwowania plików statycznych oraz wystawienia diagnostycznego endpointu `GET /api/state`.
* **Socket.io zamiast MQTT lub surowego WebSocketa:**
  * **Dlaczego nie MQTT:** Z protokołem MQTT i brokerem Mosquitto miałem już wcześniej praktyczną styczność (m.in. przy integracji odkurzacza automatycznego z oprogramowaniem Valetudo) i wiem, że świetnie sprawdza się przy fizycznych urządzeniach IoT czy sterownikach PLC. Tutaj jednak wymagałby stawiania i konfigurowania osobnego brokera obok aplikacji, co przy projekcie przeglądarkowym byłoby zbędnym narzutem.
  * **Dlaczego Socket.io zamiast czystego `WS`:** Surowy WebSocket wymaga ręcznego dopisania automatycznego wznawiania połączenia po zerwaniu sieci, rozgłaszania wiadomości oraz potwierdzeń odbioru. Socket.io podpina się bezpośrednio pod ten sam serwer HTTP co Express i dostarcza te mechanizmy od ręki.


* **SQLite (`sqlite3`):** Wybrałem SQLite, ponieważ projekt uruchamia się od razu po `npm start` bez konieczności instalowania czy konfigurowania zewnętrznego serwera bazodanowego, a jednocześnie zapewnia transakcje SQL i trwały zapis historii zmian.

### Czego nauczyłem się przy tym zadaniu (Express + Socket.io)

Zarówno Express.js, jak i Socket.io poznawałem specjalnie pod kątem tego projektu. Najciekawsze elementy, które musiałem rozpracować podczas implementacji:

* **Spięcie Expressa i Socket.io na jednym porcie:** Zrozumienie, że `app.listen()` tworzy wewnętrzny serwer HTTP, ale aby podpiąć Socket.io pod ten sam port, trzeba jawnie utworzyć instancję `http.createServer(app)` i przekazać ją do obu warstw.
* **Potwierdzenia odbioru (Acknowledgements) zamiast ślepego `emit`:** Zależało mi, aby formularz na stanowisku pokazywał błąd walidacji lub potwierdzenie zapisu dopiero wtedy, gdy serwer faktycznie zatwierdzi transakcję w bazie. Zastosowanie funkcji zwrotnej (*callback*) w zdarzeniu `variable:update` pozwoliło zwrócić wynik zapisu wyłącznie do konkretnego nadawcy, a dopiero potem rozesłać nowy stan do wszystkich przez `io.emit`.
* **Kolejkowanie zapisów przy asynchronicznym `sqlite3`:** Podczas testowania równoczesnych zapisów z kilku stanowisk okazało się, że współdzielone połączenie w `sqlite3` potrafi zgłosić konflikt transakcji (`SQLITE_BUSY`). Rozwiązałem to prostą kolejką obietnic w `src/db.js` oraz włączeniem trybu WAL.

### Przepływ danych i osobne formularze zmiennych

Klient nie aktualizuje widoku lokalnie przed odpowiedzią serwera. Każda zmiana przechodzi przez walidację w `src/validator.js`, następnie w ramach jednej transakcji w `src/db.js` pobierana jest poprzednia wartość (`previous_value`), aktualizowana tabela `current_state` i dopisywany rekord do `change_history`. Dopiero po wykonaniu `COMMIT` serwer rozsyła zdarzenie `state:updated`.

Na ekranie `/stacja/:nrstacji` każda z trzech zmiennych ma własny formularz i osobny przycisk zapisu. Gdyby wszystkie pola były wysyłane jednym wspólnym przyciskiem, operator zmieniający tylko temperaturę mógłby nieświadomie nadpisać ciśnienie starą wartością wczytaną kilka minut wcześniej.

---

## 4. Struktura projektu i kontrakt danych

```text
process-variables-monitor/
├── .editorconfig
├── .gitignore
├── docs/
│   └── images/                  # Zrzuty ekranu i schemat bazy danych
│       ├── zdjecie1.png
│       ├── zdjecie1uzupelnienie.png
│       ├── zdjecie2stanowisko.png
│       ├── zdjecie3synchronizacja.png
│       └── zdjecie4sqlite.png
├── public/
│   ├── css/style.css            # Styl interfejsu (ciemny motyw)
│   ├── js/dashboard.js          # Obsługa wykresu Chart.js, kafelków i historii
│   ├── js/station.js            # Formularze stanowiska i komunikacja Socket.io
│   ├── dashboard.html
│   └── station.html
├── scripts/
│   └── simulate.js              # Symulator 3 stanowisk, nowy pomiar naprzemiennie co 2 s
├── src/
│   ├── config.js                # Konfiguracja portu, ścieżki DB oraz zakresów zmiennych
│   ├── db.js                    # Inicjalizacja SQLite, transakcje i kolejka zapisu
│   ├── routes.js                # Routing Express i walidacja parametru :nrstacji
│   ├── sockets.js               # Obsługa zdarzeń Socket.io i broadcast zmian
│   └── validator.js             # Walidacja nazwy stanowiska oraz wartości liczbowych
├── tests/
│   └── integration.test.js      # Testy integracyjne (node:test)
├── package-lock.json
├── package.json
├── server.js                    # Punkt wejścia aplikacji
└── README.md

```

Domyślna ścieżka bazy SQLite to `data/process.sqlite`; katalog i baza są tworzone przy inicjalizacji. Zmienna środowiskowa `DB_PATH` może wskazać inną lokalizację.

### Schemat bazy SQLite

<div align="center">

![Schemat bazy SQLite](docs/images/zdjecie4sqlite.png)

</div>

* **`current_state`** - przechowuje aktualny stan 3 zmiennych (wypełniana wartościami startowymi przez `INSERT OR IGNORE`), dzięki czemu pobranie aktualnego stanu przy wejściu nowego klienta to odczyt zawsze 3 rekordów. Kolumny: `variable_key`, `display_name`, `unit`, `current_value`, `updated_at`, `updated_by_station`.
* **`change_history`** - dziennik wszystkich zmian. Kolumny: `id`, `variable_key`, `previous_value`, `new_value`, `station_id`, `changed_at`; `variable_key` jest kluczem obcym do `current_state`. W wynikach odczytu historii `display_name` i `unit` są dołączane z `current_state`.

### Kontrakt zdarzeń Socket.io

1. **Żądanie zmiany ze stanowiska (`variable:update`):**

```json
{
  "stationId": "ST-01",
  "variableKey": "temperatura",
  "rawValue": "24,5"
}
```

2. **Rozgłoszenie aktualizacji do wszystkich klientów (`state:updated`):**

```json
{
  "currentState": [
    {
      "variable_key": "temperatura",
      "display_name": "Temperatura",
      "unit": "°C",
      "current_value": 24.5,
      "updated_at": "2026-12-06T11:30:00.000Z",
      "updated_by_station": "ST-01"
    }
  ],
  "latestChange": {
    "id": 1,
    "variable_key": "temperatura",
    "display_name": "Temperatura",
    "unit": "°C",
    "previous_value": 21.0,
    "new_value": 24.5,
    "station_id": "ST-01",
    "changed_at": "2026-12-06T11:30:00.000Z"
  }
}
```

---

## 5. Obsłużone przypadki brzegowe

* **Walidacja liczb i polski przecinek:** Standardowe `Number("")` w JavaScript zwraca `0`. Moduł `src/validator.js` odrzuca puste ciągi, `NaN`, `Infinity` oraz wartości spoza dopuszczalnego zakresu zmiennej, a przecinek dziesiętny zamienia na kropkę (`24,5 -> 24.5`).
* **Walidacja parametru `:nrstacji` i ochrona przed XSS:** Identyfikator stanowiska z URL jest filtrowany wyrażeniem `^[a-zA-Z0-9_-]{1,20}$` i zamieniany na wielkie litery. Po stronie front-endu wszystkie dane wstawiane są do DOM wyłącznie przez `textContent`.
* **Ochrona wpisywanego tekstu na stanowisku:** Gdy operator wpisuje nową wartość w pole formularza, a w tym czasie inne stanowisko prześle aktualizację, odświeżają się wyłącznie wyświetlane wartości na kafelkach - bez resetowania aktywnego pola tekstowego.
* **Dwie osie Y na wykresie:** Temperatura (`-20..300 °C`) oraz prędkość linii (`0..120 m/min`) mają inną skalę niż ciśnienie (`0..25 bar`), dlatego ciśnienie zostało przypisane do osobnej, prawej osi Y.

---

## 6. Znane ograniczenia (co wymagałoby dopracowania przed produkcją)

Świadomie utrzymałem zakres projektu na poziomie prostego MVP, jednak przy docelowym wdrożeniu na hali należałoby zaadresować trzy kwestie:

1. **Brak autoryzacji i blokady stanowisk:** Obecnie każdy, kto otworzy adres `/stacja/SIM-ST01`, może ręcznie wysłać pomiar w imieniu tego stanowiska równolegle z automatem. W środowisku produkcyjnym wymagana byłaby autoryzacja tokenem lub powiązanie sesji z konkretnym urządzeniem.
2. **Oś X wykresu oparta na zdarzeniach:** Wykres pokazuje kolejne zarejestrowane zmiany zamiast ciągłej, równomiernej osi czasu - gdy jedno stanowisko aktualizuje tylko ciśnienie, pozostałe dwie serie utrzymują w tym punkcie swoją ostatnią znaną wartość.
3. **Brak paginacji historii zmian:** Przy kilkudziesięciu tysiącach rekordów w tabeli `change_history` ładowanie całej historii naraz obciążyłoby przeglądarkę - konieczne byłoby dodanie limitowania zapytań SQL oraz stronicowania po stronie API.

---

## 7. Symulator ruchu i testy

### Symulator stanowisk (`npm run simulate`)

Skrypt łączy 3 wirtualne stanowiska (`SIM-ST01`, `SIM-ST02`, `SIM-ST03`) do uruchomionego serwera i co 2 sekundy wysyła nowy pomiar, naprzemiennie z jednego stanowiska, co pozwala od razu przetestować działanie wykresu i tabeli historii na `/dashboard`:

1. W pierwszym terminalu uruchom serwer: `npm start`
2. Otwórz w przeglądarce: http://localhost:3000/dashboard
3. W drugim terminalu uruchom symulator: `npm run simulate`

### Testy automatyczne (`npm test`)

Wykorzystują wbudowany w Node.js moduł `node:test`. Uruchamiają odizolowaną instancję serwera na porcie `3099` z tymczasową bazą danych i weryfikują routing, inicjalizację bazy, walidację danych, rozgłaszanie Socket.io oraz 9 równoległych zapisów z 3 stanowisk jednocześnie.
