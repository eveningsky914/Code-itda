package com.codeitda.mycode;

import com.codeitda.github.GithubCollector.Source;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import static org.junit.jupiter.api.Assertions.*;

class TreeSitterChunkerTest {
    private static Source file(String extension, String code) {
        return new Source("src/파일." + extension, code, extension, "a".repeat(40));
    }

    static Stream<Arguments> samples() {
        return Stream.of(
            Arguments.of("java", "class Orders {\n" + "  // 한글 🍀\n".repeat(37),
                "  String read() {\n    String s = \"주문 🍀\";\n    return s;\n  }\n}"),
            Arguments.of("sql", "SELECT 1;\n".repeat(38), "SELECT\n  '주문 🍀'\nFROM orders;"),
            Arguments.of("py", "# 한글\n".repeat(38), "def read():\n    s = '주문 🍀'\n    return s"),
            Arguments.of("js", "// 한글\n".repeat(38), "function read() {\n  return '주문 🍀';\n}"),
            Arguments.of("jsx", "// 한글\n".repeat(38), "const App = () => (\n  <p>주문 🍀</p>\n);"),
            Arguments.of("ts", "// 한글\n".repeat(38), "function read(): string {\n  return '주문 🍀';\n}"),
            Arguments.of("tsx", "// 한글\n".repeat(38), "export function App() {\n  return <p>주문 🍀</p>;\n}")
        );
    }

    @ParameterizedTest
    @MethodSource("samples")
    void keepsWholeUnitAndOriginalRows(String extension, String prefix, String unit) {
        var source = file(extension, (prefix + unit).replace("\n", "\r\n"));
        var baseline = Chunking.V1.split("owner", "repo", source);
        assertEquals(40, baseline.getFirst().endLine());
        var chunks = Chunking.V2.split("owner", "repo", source);
        assertEquals(2, chunks.size());
        assertEquals(38, chunks.getFirst().endLine());
        var last = chunks.getLast();
        assertEquals(39, last.startLine());
        assertEquals(38 + unit.lines().count(), last.endLine());
        assertEquals(unit, last.code());
        assertEquals(CodeSearch.sha256(unit), last.hash());
        assertEquals(prefix + unit, chunks.getFirst().code() + "\n" + last.code());
        assertEquals(chunks, Chunking.V2.split("owner", "repo", source));
    }

    @Test void invalidUnsupportedAndBlankUseBaseline() {
        for (var source : List.of(file("java", "class Bad {\n" + "// x\n".repeat(37)
                + "void ok() {\n int i = 1;\n}\n???"), file("go", "package main\n".repeat(43)), file("sql", " \n"))) {
            assertEquals(Chunking.V1.split("o", "r", source), Chunking.V2.split("o", "r", source));
        }
    }

    @Test void respectsCharacterLimitAndHandlesOversizedUnit() {
        String prefix = "//" + "한".repeat(3000) + "\r//" + "글".repeat(2975) + "\r";
        var file = file("js", prefix + "function read() {\r  return 1;\r}");
        assertEquals(4, Chunking.V1.split("o", "r", file).getLast().startLine());
        assertEquals(3, Chunking.V2.split("o", "r", file).getLast().startLine());
        var longFile = file("js", "function read() {\n" + "  // 한글\n".repeat(85) + "}");
        var chunks = Chunking.V2.split("o", "r", longFile);
        assertEquals(List.of(40, 80, 87), chunks.stream().map(CodeSearch.Chunk::endLine).toList());
        assertTrue(chunks.stream().allMatch(c -> c.code().length() <= 6000));
    }
}
