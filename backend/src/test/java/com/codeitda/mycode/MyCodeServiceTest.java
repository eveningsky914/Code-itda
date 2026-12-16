package com.codeitda.mycode;

import com.codeitda.github.GithubCollector;
import com.codeitda.github.GithubCollector.Snapshot;
import com.codeitda.github.GithubCollector.Source;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:mycode-service;MODE=MySQL;DB_CLOSE_DELAY=-1")
@ActiveProfiles("mycode-test")
class MyCodeServiceTest {
    @MockitoBean GithubCollector github;
    @Autowired MyCodeService service;
    @Autowired JdbcTemplate jdbc;
    @Autowired MyCodeStore store;

    @Test void configuredChunkingPersistsSearchableKoreanSource(
            @Value("${mycode.chunking:V1}") String mode) {
        String query = "SELECT\n  '주문 🍀'\nFROM orders;";
        var file = new Source("query.sql", "SELECT 1;\n".repeat(38) + query, "sql", "a".repeat(40));
        when(github.collect("demo/repo", "main", "/")).thenReturn(
            new Snapshot("demo/repo", "main", "/", "b".repeat(40), List.of(file), 0, false));
        String account = "chunk-comparison";
        var analysis = service.analyze(account, "demo/repo", "main", "/", false, false);
        assertEquals(2, analysis.chunks());
        var result = service.search(account, Set.of(analysis.id()), "", "orders", false, false, false);
        var match = result.keywordCandidates().getFirst().chunk();
        assertEquals(41, match.endLine());
        if ("V2".equalsIgnoreCase(mode)) {
            assertEquals(39, match.startLine());
            assertEquals(query, match.code());
        } else {
            assertEquals(41, match.startLine());
            assertEquals("FROM orders;", match.code());
        }
    }

    @Test void reanalysisReusesHashAndPublishesNewCommit() {
        String firstCommit = "1".repeat(40);
        String nextCommit = "2".repeat(40);
        var file = new Source("orders.sql", "SELECT * FROM orders;", "sql", "3".repeat(40));
        when(github.collect("demo/repo", "main", "/")).thenReturn(
            new Snapshot("demo/repo", "main", "/", firstCommit, List.of(file), 0, false),
            new Snapshot("demo/repo", "main", "/", nextCommit, List.of(file,
                new Source("write.sql", "INSERT INTO orders VALUES (2);", "sql", "4".repeat(40))), 0, false));
        var first = service.analyze("cache-account", "https://github.com/Demo/Repo.git/", "main", "/", false, false);
        var next = service.reanalyze("cache-account", first.id(), false, false);
        assertEquals(first.id(), next.id());
        assertEquals(nextCommit, next.commit());
        assertEquals(2, next.chunks());
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM mycode_embedding WHERE account_key = ?",
            Integer.class, CodeSearch.sha256("cache-account")));
        var found = service.search("cache-account", Set.of(next.id()), "SELECT", "", true, false, false);
        assertTrue(found.verified().stream().anyMatch(item -> item.chunk().commit().equals(nextCommit)));
        assertTrue(service.analyses("different-account").isEmpty());
        assertEquals("ANALYSIS_NOT_FOUND", assertThrows(MyCodeProblem.class,
            () -> service.search("different-account", Set.of(next.id()), "SELECT", "", true, false, false)).code());
        when(github.collect(MyCodeSample.REPOSITORY, null, null)).thenReturn(MyCodeSample.snapshot());
        var unrelated = service.analyze("cache-account", MyCodeSample.REPOSITORY, null, null, false, false);
        assertTrue(service.search("cache-account", Set.of(first.id()), "JOIN", "", true, false, false)
            .candidates().stream().noneMatch(item -> item.chunk().repository().equals(unrelated.repository())));
        assertThrows(IllegalArgumentException.class, () -> service.analyze("cache-account", "demo/repo", null, null, true, false));
        assertEquals("AI_NOT_CONFIGURED", assertThrows(MyCodeProblem.class,
            () -> service.analyze("cache-account", "demo/repo", null, null, true, true)).code());
    }

    @Test void separatesBranchesAndRootsAndPreservesScopedSearchAfterFailedReanalysis() {
        String account = "scope-account";
        String repository = "demo/repo";
        var first = new Source("src/db/query.sql", "SELECT * FROM customers;", "sql", "a".repeat(40));
        var second = new Source("Src/db/query.sql", "SELECT * FROM orders;", "sql", "b".repeat(40));
        when(github.collect(repository, "main", "/src/db")).thenReturn(
            new Snapshot(repository, "main", "/src/db", "1".repeat(40), List.of(first), 0, false));
        when(github.collect(repository, "main", "/Src/db")).thenReturn(
            new Snapshot(repository, "main", "/Src/db", "1".repeat(40), List.of(second), 0, false));
        when(github.collect(repository, "release/main", "/src/db")).thenReturn(
            new Snapshot(repository, "release/main", "/src/db", "2".repeat(40), List.of(first), 0, false));
        var scoped = service.analyze(account, repository, "main", "/src/db", false, false);
        var otherRoot = service.analyze(account, repository, "main", "/Src/db", false, false);
        var otherBranch = service.analyze(account, repository, "release/main", "/src/db", false, false);
        assertEquals(3, Set.of(scoped.id(), otherRoot.id(), otherBranch.id()).size());
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM mycode_embedding WHERE account_key = ?",
            Integer.class, CodeSearch.sha256(account)));
        assertEquals("ANALYSIS_NOT_FOUND", assertThrows(MyCodeProblem.class,
            () -> service.reanalyze("another-user", scoped.id(), false, false)).code());

        when(github.collect(repository, "main", "/src/db")).thenThrow(new MyCodeProblem(
            org.springframework.http.HttpStatus.NOT_FOUND, "GITHUB_ROOT_NOT_FOUND", "Directory deleted"));
        assertEquals("GITHUB_ROOT_NOT_FOUND", assertThrows(MyCodeProblem.class,
            () -> service.reanalyze(account, scoped.id(), false, false)).code());
        assertTrue(service.analyses(account).stream().anyMatch(item -> item.id() == scoped.id()
            && item.commit().equals(scoped.commit()) && item.root().equals(scoped.root())));
        var matches = service.search(account, Set.of(scoped.id()), "SELECT", "", true, false, false);
        assertEquals(List.of("src/db/query.sql"), matches.verified().stream().map(match -> match.chunk().path()).toList());
        assertEquals(List.of("src/db/query.sql"), matches.keywordCandidates().stream().map(match -> match.chunk().path()).toList());
    }

    @Test void exercisesTwelveConceptsAndSeparatesKeywordsFromEvidence() {
        when(github.collect(MyCodeSample.REPOSITORY, null, null)).thenReturn(MyCodeSample.snapshot());
        var analysis = service.analyze("concept-account", MyCodeSample.REPOSITORY, null, null, false, false);
        var expected = Map.of("ENTITY", "schema.sql", "ATTRIBUTE", "schema.sql", "RELATIONSHIP", "schema.sql",
            "IDENTIFIER", "schema.sql", "TRANSACTION", "checkout.sql", "SELECT", "order-report.sql",
            "WHERE", "order-report.sql", "JOIN", "order-report.sql", "DML", "checkout.sql", "DDL", "schema.sql");
        assertEquals(12, MyCodeConcepts.catalog().size());
        expected.forEach((concept, file) -> {
            var result = service.search("concept-account", Set.of(analysis.id()), concept, "", true, false, false);
            assertTrue(result.verified().stream().anyMatch(item -> item.chunk().path().endsWith(file)), concept);
        });
        var normalization = service.search("concept-account", Set.of(analysis.id()), "NORMALIZATION", "", true, false, false);
        assertFalse(normalization.candidates().isEmpty());
        assertTrue(normalization.candidates().stream().allMatch(item -> item.verdict().uncertain()));
        assertTrue(normalization.verified().isEmpty());
        var pivot = service.search("concept-account", Set.of(analysis.id()), "PIVOT_UNPIVOT", "", true, false, false);
        assertTrue(pivot.verified().isEmpty());
        var bare = service.search("concept-account", Set.of(analysis.id()), "JOIN", "", false, false, false);
        var expanded = service.search("concept-account", Set.of(analysis.id()), "JOIN", "", true, false, false);
        assertTrue(bare.candidates().stream().anyMatch(item ->
            item.chunk().path().endsWith("navigation.js") && !item.verdict().relevant()));
        assertTrue(bare.keywordCandidates().stream().anyMatch(item -> item.chunk().path().endsWith("navigation.js")));
        assertNotEquals(bare.candidates().getFirst().score(), expanded.candidates().getFirst().score());
        assertTrue(expanded.verified().stream().noneMatch(item -> item.chunk().path().endsWith("navigation.js")));
    }

    @Test void cacheSeparatesModelsAndAccountsAndQuotaIsBounded() {
        String hash = CodeSearch.sha256("model-specific");
        var mock = store.saveEmbedding("a".repeat(64), "mock-hash-v1", hash, new double[] {1});
        var real = store.saveEmbedding("a".repeat(64), "openai:example", hash, new double[] {1, 0});
        assertNotEquals(mock.id(), real.id());
        assertEquals(2, store.embedding("a".repeat(64), "openai:example", hash).orElseThrow().vector().length);
        assertTrue(store.embedding("b".repeat(64), "openai:example", hash).isEmpty());
        assertTrue(store.reserveAiCall(2));
        assertTrue(store.reserveAiCall(2));
        assertFalse(store.reserveAiCall(2));
    }
}
