package com.codeitda.mycode;

import java.util.Locale;
import java.util.Map;

/** Curated search hints for the query vector only. Never sent to the verifier. */
final class QueryExpansion {
    private QueryExpansion() {}

    private static final Map<String, String> TERMS = Map.ofEntries(
        Map.entry("DB-01-01-01", "data model|ERD|entity relationship|schema"),
        Map.entry("DB-01-01-02", "entity|@Entity|@Table|CREATE TABLE|persistent class"),
        Map.entry("DB-01-01-03", "attribute|@Column|VARCHAR|DECIMAL|columnDefinition"),
        Map.entry("DB-01-01-04", "FOREIGN KEY|REFERENCES|@JoinColumn|@OneToMany|@ManyToOne"),
        Map.entry("DB-01-01-05", "PRIMARY KEY|@Id|@EmbeddedId|UNIQUE|composite key"),
        Map.entry("DB-01-02-01", "normalization|functional dependency|1NF|2NF|3NF|BCNF"),
        Map.entry("DB-01-02-02", "JOIN ON|foreign key|@JoinColumn|join fetch"),
        Map.entry("DB-01-02-03", "transaction boundary|@Transactional|atomicity|commit|rollback"),
        Map.entry("DB-01-02-04", "NULL|IS NULL|NOT NULL|nullable|COALESCE"),
        Map.entry("DB-01-02-05", "natural key|surrogate key|@NaturalId|@GeneratedValue|AUTO_INCREMENT"),
        Map.entry("DB-02-01-01", "relational database|RDBMS|relation|table|tuple|primary key"),
        Map.entry("DB-02-01-02", "SELECT|FROM|DISTINCT|projection|AS"),
        Map.entry("DB-02-01-03", "scalar function|SUBSTR|CONCAT|ROUND|CAST|COALESCE"),
        Map.entry("DB-02-01-04", "WHERE|predicate|BETWEEN|LIKE|IS NULL|IN"),
        Map.entry("DB-02-01-05", "GROUP BY|HAVING|COUNT|SUM|AVG"),
        Map.entry("DB-02-01-06", "ORDER BY|ASC|DESC|NULLS FIRST|Sort.by"),
        Map.entry("DB-02-01-07", "JOIN ON|equi join|join fetch|@JoinColumn"),
        Map.entry("DB-02-01-08", "INNER JOIN|LEFT OUTER JOIN|FULL OUTER JOIN|CROSS JOIN|USING"),
        Map.entry("DB-02-02-01", "subquery|nested SELECT|EXISTS|NOT EXISTS|correlated subquery"),
        Map.entry("DB-02-02-02", "UNION|UNION ALL|INTERSECT|EXCEPT|MINUS"),
        Map.entry("DB-02-02-03", "ROLLUP|CUBE|GROUPING SETS|GROUPING_ID"),
        Map.entry("DB-02-02-04", "OVER|PARTITION BY|ROW_NUMBER|RANK|LAG|LEAD"),
        Map.entry("DB-02-02-05", "ORDER BY|LIMIT|FETCH FIRST|TOP|ROWNUM|ROW_NUMBER"),
        Map.entry("DB-02-02-06", "self join|WITH RECURSIVE|CONNECT BY|PRIOR|parent_id"),
        Map.entry("DB-02-02-07", "PIVOT|UNPIVOT|conditional aggregation|SUM CASE WHEN"),
        Map.entry("DB-02-02-08", "regex|REGEXP|REGEXP_LIKE|REGEXP_REPLACE|REGEXP_SUBSTR"),
        Map.entry("DB-02-03-01", "INSERT INTO|UPDATE SET|DELETE FROM|MERGE INTO"),
        Map.entry("DB-02-03-02", "BEGIN TRANSACTION|COMMIT|ROLLBACK|SAVEPOINT|@Transactional"),
        Map.entry("DB-02-03-03", "CREATE TABLE|ALTER TABLE|DROP TABLE|TRUNCATE TABLE|CREATE INDEX"),
        Map.entry("DB-02-03-04", "GRANT|REVOKE|privileges|WITH GRANT OPTION")
    );

    static String expand(String code, String query) {
        String terms = code == null ? null : TERMS.get(code);
        if (terms == null) return query;
        String original = " " + query.toLowerCase(Locale.ROOT) + " ";
        StringBuilder result = new StringBuilder(query);
        for (String term : terms.split("\\|")) {
            if (!original.contains(" " + term.toLowerCase(Locale.ROOT) + " ")) {
                result.append(' ').append(term);
            }
        }
        return result.toString();
    }
}
