package com.codeitda.mycode;

import com.codeitda.github.GithubCollector;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class QueryExpansionTest {
    @Test void learningSearchReturnsOnlyTheLlmSelectionEvenWhenRankedLast() {
        var ai = mock(AiProviders.class);
        var store = mock(MyCodeStore.class);
        var service = new MyCodeService(mock(GithubCollector.class), ai, store, Chunking.V2, true, 300, 2, 900, 5);
        var analysis = new MyCodeStore.Analysis(1, "demo/repo", "github", "test", "main", "/", "a".repeat(40),
            1, 5, 0, false, Instant.EPOCH);
        String owner = CodeSearch.sha256("user");
        var codes = List.of("SELECT 1", "SELECT 2", "SELECT 3", "SELECT 4", "SELECT 5");
        var chunks = CodeSearch.split(owner, "demo/repo", "demo.sql", String.join("\n", codes), 1);
        when(store.analyses(owner)).thenReturn(List.of(analysis));
        when(store.chunks(owner, analysis)).thenReturn(chunks.stream().map(chunk ->
            new MyCodeStore.Indexed(chunk, 1, new double[]{10, chunk.startLine()})).toList());
        when(ai.model(true)).thenReturn("test");
        when(ai.embed("조회", true, true)).thenReturn(new double[]{1, 0});
        var choice = new AiProviders.Selection(4, new AiProviders.Verdict(true, "설명", false));
        when(ai.selectBest("조회", codes, true)).thenReturn(java.util.Optional.of(choice))
            .thenReturn(java.util.Optional.empty());
        var result = service.search("user", Set.of(1L), null, "조회", false, true, true, true);
        assertEquals(List.of("SELECT 5"), result.verified().stream().map(m -> m.chunk().code()).toList());
        assertTrue(result.candidates().isEmpty() && result.keywordCandidates().isEmpty());
        assertTrue(service.search("user", Set.of(1L), null, "조회", false, true, true, true).verified().isEmpty());
        verify(ai, never()).verifyBatch(anyString(), anyList(), anyBoolean());
    }

    @Test void preservesFreeTextAndAvoidsRepeatedTerms() {
        assertEquals("사용자 검색", QueryExpansion.expand(null, "사용자 검색"));
        assertEquals("자유 입력", QueryExpansion.expand("unknown", "자유 입력"));
        String query = QueryExpansion.expand("DB-02-03-02", "TCL commit");
        assertTrue(query.contains("SAVEPOINT"));
        assertFalse(query.contains(" COMMIT"));
        assertEquals(query, QueryExpansion.expand("DB-02-03-02", query));
    }

    @ParameterizedTest
    @CsvSource({"V1,true,false", "V2,false,false", "V2,true,true"})
    void expandsOnlyEmbedding(Chunking mode, boolean enabled, boolean expected) {
        var ai = mock(AiProviders.class);
        var store = mock(MyCodeStore.class);
        var service = new MyCodeService(mock(GithubCollector.class), ai, store, mode, enabled, 300, 2, 900, 5);
        var analysis = new MyCodeStore.Analysis(1, "demo/repo", "github", "test", "main", "/", "a".repeat(40),
            1, 1, 0, false, Instant.EPOCH);
        String owner = CodeSearch.sha256("user");
        var chunk = CodeSearch.split(owner, "demo/repo", "demo.sql", "ROLLUP", 40).getFirst();
        when(store.analyses(owner)).thenReturn(List.of(analysis));
        when(store.chunks(owner, analysis)).thenReturn(List.of(new MyCodeStore.Indexed(chunk, 1, new double[]{1})));
        when(ai.model(true)).thenReturn("test");
        when(ai.embed(anyString(), eq(true), eq(true))).thenReturn(new double[]{1});
        when(ai.verifyBatch(anyString(), anyList(), eq(true))).thenReturn(List.of(new AiProviders.Verdict(true, "", false)));
        String original = "그룹 함수";
        var result = service.search("user", Set.of(1L), "DB-02-02-03", original, false, true, true);
        verify(ai).embed(expected ? original + " ROLLUP CUBE GROUPING SETS GROUPING_ID" : original, true, true);
        verify(ai).verifyBatch(original, List.of("ROLLUP"), true);
        assertTrue(result.keywordCandidates().isEmpty());
    }
}
