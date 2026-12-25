import { describe, expect, it } from 'vitest'
import { GitLogStreamParser, parseGitLog } from '../packages/statistics-core/src/git-log-parser'

const rs = '\u001e'
const nul = '\0'

describe('Git log parser', () => {
  it('preserves Unicode, tabs, newlines, binary changes, and NUL-form renames', () => {
    const record = createRecord(
      ['a'.repeat(40), '', '홍길동', 'hong@example.test', 'Alias 😀', 'alias@example.test', '1710000000', '2024-03-10 10:00:00 +0900'],
      [
        `3\t1\tdir/한글\t이름\nfile.ts${nul}`,
        `-\t-\tassets/image.png${nul}`,
        `2\t0\t${nul}old name.ts${nul}새 이름.ts${nul}`,
      ],
    )

    const [commit] = parseGitLog(record)

    expect(commit?.authorName).toBe('홍길동')
    expect(commit?.rawAuthorName).toBe('Alias 😀')
    expect(commit?.fileChanges).toEqual([
      {
        path: 'dir/한글\t이름\nfile.ts',
        additions: 3,
        deletions: 1,
        binary: false,
        renamed: false,
      },
      {
        path: 'assets/image.png',
        additions: null,
        deletions: null,
        binary: true,
        renamed: false,
      },
      {
        path: '새 이름.ts',
        previousPath: 'old name.ts',
        additions: 2,
        deletions: 0,
        binary: false,
        renamed: true,
      },
    ])
  })

  it('parses records correctly when UTF-8 text and separators span stream chunks', () => {
    const first = createRecord(
      ['a'.repeat(40), '', '첫 번째', 'one@example.test', '첫 번째', 'one@example.test', '1710000000', '2024-03-10 10:00:00 +0900'],
      [`1\t0\t가.ts${nul}`],
    )
    const second = createRecord(
      ['b'.repeat(40), 'a'.repeat(40), '두 번째', 'two@example.test', '두 번째', 'two@example.test', '1710003600', '2024-03-10 11:00:00 +0900'],
      [`0\t1\t나.ts${nul}`],
    )
    const parser = new GitLogStreamParser()
    const output = first + second
    for (let index = 0; index < output.length; index += 3) parser.push(output.slice(index, index + 3))

    expect(parser.finish().map((commit) => commit.hash)).toEqual(['a'.repeat(40), 'b'.repeat(40)])
  })
})

function createRecord(fields: readonly string[], numstat: readonly string[]): string {
  return `${rs}${fields.join(nul)}${nul}\n${numstat.join('')}`
}
