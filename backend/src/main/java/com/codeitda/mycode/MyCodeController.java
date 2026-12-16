package com.codeitda.mycode;

import com.codeitda.github.GithubCollector;
import com.codeitda.auth.AuthenticatedMember;
import com.codeitda.concept.ConceptService;
import com.codeitda.github.repository.GitHubRepositoryService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import java.util.Map;
import java.util.Set;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping(MyCodeController.PATH)
@ConditionalOnProperty(name = "mycode.enabled", havingValue = "true")
public class MyCodeController {
    static final String PATH = "/api/v1/mycode";
    private final MyCodeService service;
    private final ConceptService concepts;
    private final GitHubRepositoryService selections;
    private final GithubCollector github;

    MyCodeController(MyCodeService service, ConceptService concepts, GitHubRepositoryService selections, GithubCollector github) {
        this.service = service;
        this.concepts = concepts;
        this.selections = selections;
        this.github = github;
    }

    public record AnalyzeRequest(String repository, String branch, String root, Boolean external, Boolean consent, Long savedRepositoryId) {}
    public record ReanalyzeRequest(Boolean external, Boolean consent) {}
    public record SearchRequest(Set<Long> analysisIds, String conceptCode, String conceptText,
                                Boolean includeDescription, Boolean external, Boolean consent, Boolean bestOnly) {}

    @GetMapping("/options")
    Map<String, Object> options() {
        return data(Map.of("capabilities", service.capabilities(), "concepts", concepts.searchableConcepts()));
    }

    @GetMapping("/repositories")
    Map<String, Object> repositories(@AuthenticationPrincipal Jwt jwt) {
        return data(service.analyses(account(jwt)));
    }

    @GetMapping("/github/repository")
    Map<String, Object> githubRepository(@RequestParam String repository, @RequestParam(defaultValue = "1") int page) {
        return data(github.branches(repository, page));
    }

    @GetMapping("/github/directories")
    Map<String, Object> githubDirectories(@RequestParam String repository, @RequestParam(required = false) String branch,
                                          @RequestParam(defaultValue = "/") String path) {
        return data(github.directories(repository, branch, path));
    }

    @PostMapping("/analyses")
    Map<String, Object> analyze(@AuthenticationPrincipal Jwt jwt, @RequestBody AnalyzeRequest request) {
        long memberId = AuthenticatedMember.id(jwt);
        String repository = request.savedRepositoryId() == null ? request.repository()
            : selections.resolveSaved(memberId, request.savedRepositoryId());
        return data(service.analyze(account(jwt), repository, request.branch(), request.root(),
            Boolean.TRUE.equals(request.external()), Boolean.TRUE.equals(request.consent())));
    }

    @PostMapping("/analyses/{id}/reanalyze")
    Map<String, Object> reanalyze(@AuthenticationPrincipal Jwt jwt, @PathVariable long id, @RequestBody ReanalyzeRequest request) {
        return data(service.reanalyze(account(jwt), id, Boolean.TRUE.equals(request.external()),
            Boolean.TRUE.equals(request.consent())));
    }

    @PostMapping("/search")
    Map<String, Object> search(@AuthenticationPrincipal Jwt jwt, @RequestBody SearchRequest request) {
        boolean includeDescription = Boolean.TRUE.equals(request.includeDescription());
        String catalogCode = null;
        String text = request.conceptText() == null ? "" : request.conceptText().strip();
        if (request.conceptCode() != null && !request.conceptCode().isBlank()) {
            var concept = concepts.searchableConcept(request.conceptCode());
            catalogCode = concept.code();
            text = String.join(" ", concept.label(), includeDescription ? concept.description() : "", text).strip();
        }
        return data(service.search(account(jwt), request.analysisIds(), catalogCode,
            text, includeDescription,
            Boolean.TRUE.equals(request.external()), Boolean.TRUE.equals(request.consent()),
            Boolean.TRUE.equals(request.bestOnly())));
    }

    private static String account(Jwt jwt) { return "member:" + AuthenticatedMember.id(jwt); }

    @ExceptionHandler(MyCodeProblem.class)
    ResponseEntity<Map<String, String>> problem(MyCodeProblem error) {
        return error(error.status(), error.code(), error.getMessage());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException error) {
        return error(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", error.getMessage());
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<Map<String, String>> malformedRequest() {
        return error(HttpStatus.BAD_REQUEST, "INVALID_JSON", "요청 JSON 형식을 확인하세요.");
    }

    @ExceptionHandler(DataAccessException.class)
    ResponseEntity<Map<String, String>> storeUnavailable() {
        return error(HttpStatus.SERVICE_UNAVAILABLE, "STORE_UNAVAILABLE", "MyCode 저장소에 접근할 수 없습니다.");
    }

    private static Map<String, Object> data(Object value) { return Map.of("data", value); }

    private static ResponseEntity<Map<String, String>> error(HttpStatus status, String code, String message) {
        return ResponseEntity.status(status).body(Map.of("code", code, "message", message));
    }
}
