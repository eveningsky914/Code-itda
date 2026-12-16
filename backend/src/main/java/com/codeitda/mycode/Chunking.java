package com.codeitda.mycode;

import com.codeitda.github.GithubCollector.Source;
import java.util.List;

enum Chunking {
    V1, V2;

    static final int MAX_LINES = 40;

    List<CodeSearch.Chunk> split(String owner, String repository, Source file) {
        if (this == V2) return TreeSitterChunker.split(owner, repository, file);
        return CodeSearch.split(owner, repository, file.path(), file.code(), MAX_LINES);
    }
}
