package com.codeitda.mycode;

import com.codeitda.github.GithubCollector;
import java.net.*;
import java.net.http.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
        "spring.datasource.url=jdbc:h2:mem:mycode-http;MODE=MySQL;DB_CLOSE_DELAY=-1",
        "mycode.analysis.real-max-chunks=450",
        "mycode.analysis.timeout-seconds=900",
        "mycode.ai.daily-call-limit=500"
    })
@ActiveProfiles("mycode-test")
@org.springframework.test.context.jdbc.Sql(scripts = "file:../database/004_concept_seed.sql",
    config = @org.springframework.test.context.jdbc.SqlConfig(encoding = "UTF-8"))
class MyCodeHttpTest {
    @LocalServerPort int port;
    @MockitoBean GithubCollector github;
    @Autowired ObjectMapper json;
    @Test void authenticatedMockPipelineAndMemberIsolation() throws Exception {
        var snapshot = new GithubCollector.Snapshot("demo/repo", "release/db", "/src/db", "a".repeat(40),
            List.of(new GithubCollector.Source("src/db/example.sql", "START TRANSACTION;\nCOMMIT;", "sql", "b".repeat(40))), 0, true);
        when(github.branches("demo/repo", 1)).thenReturn(
            new GithubCollector.RepositoryBranches("demo/repo", "main", List.of("main", "release/db"), 2));
        when(github.directories("demo/repo", "release/db", "/src")).thenReturn(
            new GithubCollector.Directories("/src", List.of("db")));
        when(github.collect("demo/repo", "release/db", "/src/db")).thenReturn(snapshot);
        HttpClient client = HttpClient.newBuilder().cookieHandler(new CookieManager()).build();
        String base = "http://localhost:" + port + "/api/v1/mycode/";
        String auth = signIn(client);
        String other = signIn(HttpClient.newHttpClient());
        var anonymous = client.send(HttpRequest.newBuilder(URI.create(base + "repositories")).GET().build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(401, anonymous.statusCode());
        assertEquals("UNAUTHORIZED", json.readTree(anonymous.body()).path("code").asString());
        var branches = client.send(HttpRequest.newBuilder(URI.create(base + "github/repository?repository=demo%2Frepo"))
            .header("Authorization", auth).GET().build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, branches.statusCode(), branches.body());
        assertEquals(2, json.readTree(branches.body()).path("data").path("nextPage").asInt());
        var directories = client.send(HttpRequest.newBuilder(URI.create(base + "github/directories?repository=demo%2Frepo&branch=release%2Fdb&path=%2Fsrc"))
            .header("Authorization", auth).GET().build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, directories.statusCode(), directories.body());
        assertEquals("db", json.readTree(directories.body()).path("data").path("directories").path(0).asString());
        var analyze = client.send(HttpRequest.newBuilder(URI.create(base + "analyses")).header("Authorization", auth).header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString("{\"repository\":\"demo/repo\",\"branch\":\"release/db\",\"root\":\"/src/db\"}")).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, analyze.statusCode(), analyze.body());
        var analysis = json.readTree(analyze.body()).path("data");
        assertEquals(1, analysis.path("chunks").asInt());
        assertEquals("/src/db", analysis.path("root").asString());
        assertEquals("release/db", analysis.path("branch").asString());
        assertTrue(analysis.path("collectionLimited").asBoolean());
        assertNotNull(java.time.Instant.parse(analysis.path("analyzedAt").asString()));
        long id = analysis.path("id").asLong();
        var repeat = client.send(HttpRequest.newBuilder(URI.create(base + "analyses/" + id + "/reanalyze"))
            .header("Authorization", auth).header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString("{}")).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, repeat.statusCode(), repeat.body());
        assertEquals(id, json.readTree(repeat.body()).path("data").path("id").asLong());
        verify(github, times(2)).collect("demo/repo", "release/db", "/src/db");
        var search = client.send(HttpRequest.newBuilder(URI.create(base + "search")).header("Authorization", auth).header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString("{\"analysisIds\":[" + id + "],\"conceptCode\":\"DB-02-03-02\",\"external\":false,\"consent\":false}")).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, search.statusCode());
        var result = json.readTree(search.body()).path("data");
        assertEquals(1, result.path("verified").size());
        assertEquals("mock", result.path("mode").asString());
        var options = client.send(HttpRequest.newBuilder(URI.create(base + "options"))
            .header("Authorization", auth).GET().build(), HttpResponse.BodyHandlers.ofString());
        var configuration = json.readTree(options.body()).path("data");
        assertEquals(450, configuration.path("capabilities").path("realChunkLimit").asInt());
        var concepts = configuration.path("concepts");
        assertEquals(30, concepts.size());
        for (var concept : concepts) {
            assertNotEquals("", QueryExpansion.expand(concept.path("code").asString(), "").strip());
            String body = json.writeValueAsString(Map.of("conceptCode", concept.path("code").asString(), "analysisIds", List.of(id)));
            assertEquals(200, send(client, base + "search", body, auth).statusCode(), concept.toString());
        }
        assertEquals(404, send(client, base + "search", "{\"analysisIds\":[" + id + "],\"conceptCode\":\"DB-02-03-02\"}", other).statusCode());
        assertEquals(404, send(client, base + "analyses/" + id + "/reanalyze", "{}", other).statusCode());
        assertEquals(401, send(client, base + "search", "{}", "Basic Zm9vOmJhcg==").statusCode());
        assertEquals(404, send(client, base + "analyses/baseline", "{}", auth).statusCode());
        assertEquals(404, send(client, "http://localhost:" + port + "/api/v1/experiments/github-a/analyze-saved", "{}", auth).statusCode());
        var experimentalRoutes = List.of("session", "csrf", "analyses/" + id + "/benchmark");
        for (String path : experimentalRoutes) {
            assertEquals(404, client.send(HttpRequest.newBuilder(URI.create(base + path))
                .header("Authorization", auth).GET().build(), HttpResponse.BodyHandlers.ofString()).statusCode());
        }
    }
    private String signIn(HttpClient client) throws Exception {
        String base = "http://localhost:" + port + "/api/v1/auth/";
        String body = json.writeValueAsString(Map.of("email", UUID.randomUUID() + "@example.com",
            "nickname", "Tester", "password", "StrongPassword123!"));
        assertEquals(201, send(client, base + "signup", body, null).statusCode());
        var login = send(client, base + "login", body, null);
        assertEquals(200, login.statusCode());
        return "Bearer " + json.readTree(login.body()).path("data").path("accessToken").asString();
    }

    private static HttpResponse<String> send(HttpClient client, String url, String body, String auth) throws Exception {
        var request = HttpRequest.newBuilder(URI.create(url)).header("Content-Type", "application/json")
            .header("X-CodeItda-Request", "web").POST(HttpRequest.BodyPublishers.ofString(body));
        if (auth != null) request.header("Authorization", auth);
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

}
