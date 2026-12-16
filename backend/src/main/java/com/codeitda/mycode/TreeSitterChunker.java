package com.codeitda.mycode;

import com.codeitda.github.GithubCollector.Source;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import org.treesitter.*;

final class TreeSitterChunker {
    private static final int MAX_CHARS = 6000;
    private static final System.Logger LOG = System.getLogger(TreeSitterChunker.class.getName());

    private TreeSitterChunker() {}

    private static TSLanguage grammar(String extension) {
        return switch (extension) {
            case "java" -> new TreeSitterJava();
            case "sql" -> new TreeSitterSql();
            case "py" -> new TreeSitterPython();
            case "js", "jsx" -> new TreeSitterJavascript();
            case "ts" -> new TreeSitterTypescript();
            case "tsx" -> new TreeSitterTsx();
            default -> null;
        };
    }

    static List<CodeSearch.Chunk> split(String owner, String repository, Source file) {
        String extension = file.language().toLowerCase(Locale.ROOT);
        String source = file.code().replace("\r\n", "\n").replace('\r', '\n');
        String[] lines = source.split("\n", -1);
        int[] cuts = new int[lines.length];
        try (var language = grammar(extension)) {
            if (language == null) return Chunking.V1.split(owner, repository, file);
            try (var parser = new TSParser()) {
                if (!parser.setLanguage(language)) throw new IllegalStateException("Incompatible grammar");
                try (var tree = parser.parseString(null, source)) {
                    var root = tree.getRootNode();
                    if (root.hasError()) {
                        LOG.log(System.Logger.Level.DEBUG, "Syntax error, using V1 for {0}", extension);
                        return Chunking.V1.split(owner, repository, file);
                    }
                    markSpans(root, lines, cuts);
                }
            }
        } catch (LinkageError | RuntimeException failure) {
            LOG.log(System.Logger.Level.WARNING, "V1 fallback for {0}: {1}", extension, failure.getClass().getSimpleName());
            return Chunking.V1.split(owner, repository, file);
        }

        List<CodeSearch.Chunk> chunks = new ArrayList<>();
        for (int start = 0; start < lines.length;) {
            int end = start + 1;
            int chars = lines[start].length();
            while (end < lines.length && end - start < Chunking.MAX_LINES
                    && chars + 1 + lines[end].length() <= MAX_CHARS) {
                chars += 1 + lines[end++].length();
            }
            // Only move a V1 cut if it would bisect a unit that fits in a fresh chunk.
            if (end < lines.length && cuts[end] > start) end = cuts[end];
            String code = String.join("\n", Arrays.copyOfRange(lines, start, end));
            if (!code.isBlank()) chunks.add(new CodeSearch.Chunk(owner, repository, file.path(),
                start + 1, end, code, CodeSearch.sha256(code), null));
            start = end;
        }
        return List.copyOf(chunks);
    }

    // Rows are zero-based. Never use UTF-8 byte offsets to slice a Java string.
    private static void markSpans(TSNode root, String[] lines, int[] cuts) {
        var pending = new ArrayDeque<TSNode>();
        pending.push(root);
        while (!pending.isEmpty()) {
            var node = pending.pop();
            if (isUnit(node.getType())) {
                int first = node.getStartPoint().getRow();
                var end = node.getEndPoint();
                int last = end.getRow() - (end.getColumn() == 0 ? 1 : 0);
                if (last >= first && last - first < Chunking.MAX_LINES) {
                    int chars = last - first;
                    for (int i = first; i <= last; i++) chars += lines[i].length();
                    if (chars <= MAX_CHARS) {
                        Arrays.fill(cuts, first + 1, last + 1, first);
                        continue;
                    }
                }
            }
            for (int i = node.getNamedChildCount() - 1; i >= 0; i--) pending.push(node.getNamedChild(i));
        }
    }

    private static boolean isUnit(String type) {
        return switch (type) {
            case "statement", "method_declaration", "constructor_declaration", "class_declaration",
                 "interface_declaration", "record_declaration", "class_definition", "function_definition",
                 "decorated_definition", "function_declaration", "generator_function_declaration",
                 "method_definition", "lexical_declaration", "variable_declaration", "export_statement",
                 "arrow_function", "block_comment" -> true;
            default -> false;
        };
    }
}
