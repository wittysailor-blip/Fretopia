"""Remove comments from the built page, so developer notes don't ship.

strip_js keeps every token of the code as it is: strings, template literals (with ${...} nesting) and regular
expression literals are copied untouched, and a comment that spans a line break becomes a line break so automatic
semicolon insertion behaves the same. tests/strip_test.js checks this by tokenising the page before and after with
acorn and comparing the two token streams.
"""
import re

# a '/' after one of these (or at the start) begins a regular expression literal, not a division
_RE_BEFORE_PUNCT = set('(,=:[!&|?{};+-*%<>~^')
_RE_BEFORE_WORDS = {'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await'}


def strip_js(src):
    out = []
    i, n = 0, len(src)
    stack = []      # open template literals: brace depth inside each ${...}
    last = ''       # last significant token, to tell a regex from a division

    def prev_allows_regex():
        if not last:
            return True
        if last in _RE_BEFORE_WORDS:
            return True
        return last[-1] in _RE_BEFORE_PUNCT and last not in (')', ']', '}')

    def read_template(i):
        """copy template text from i (just after ` or }) to the closing ` or the next ${; return (index, ended)"""
        start = i
        while i < n:
            c = src[i]
            if c == '\\':
                i += 2
                continue
            if c == '`':
                out.append(src[start:i + 1])
                return i + 1, True
            if c == '$' and i + 1 < n and src[i + 1] == '{':
                out.append(src[start:i + 2])
                return i + 2, False
            i += 1
        raise ValueError('unterminated template literal')

    while i < n:
        c = src[i]
        if c == '/' and i + 1 < n and src[i + 1] == '/':
            j = src.find('\n', i)
            i = n if j < 0 else j          # keep the newline itself
            continue
        if c == '/' and i + 1 < n and src[i + 1] == '*':
            j = src.find('*/', i + 2)
            if j < 0:
                raise ValueError('unterminated block comment')
            body = src[i:j + 2]
            out.append('\n' if '\n' in body else ' ')
            i = j + 2
            continue
        if c in '"\'':
            j = i + 1
            while j < n and src[j] != c:
                if src[j] == '\\':
                    j += 1
                elif src[j] == '\n':
                    raise ValueError('newline in string at %d' % i)
                j += 1
            out.append(src[i:j + 1])
            i = j + 1
            last = '"'
            continue
        if c == '`':
            out.append('`')
            i, ended = read_template(i + 1)
            if not ended:
                stack.append(0)
            last = '`'
            continue
        if c == '/' and prev_allows_regex():
            j, cls = i + 1, False
            while j < n:
                d = src[j]
                if d == '\\':
                    j += 2
                    continue
                if d == '\n':
                    raise ValueError('newline in regex at %d' % i)
                if cls:
                    cls = d != ']'
                elif d == '[':
                    cls = True
                elif d == '/':
                    break
                j += 1
            j += 1
            while j < n and (src[j].isalnum() or src[j] == '_'):
                j += 1                     # flags
            out.append(src[i:j])
            i = j
            last = '/re/'
            continue
        if stack and c == '{':
            stack[-1] += 1
        elif stack and c == '}':
            if stack[-1] == 0:
                stack.pop()
                out.append('}')
                i, ended = read_template(i + 1)
                if not ended:
                    stack.append(0)
                last = '`'
                continue
            stack[-1] -= 1
        if c.isspace():
            out.append(c)
            i += 1
            continue
        if c.isalnum() or c in '_$':
            j = i
            while j < n and (src[j].isalnum() or src[j] in '_$'):
                j += 1
            last = src[i:j]
            out.append(last)
            i = j
            continue
        out.append(c)
        last = c
        i += 1
    if stack:
        raise ValueError('unterminated template expression')
    return ''.join(out)


def strip_css(css):
    return re.sub(r'/\*.*?\*/', '', css, flags=re.S)


def strip_page(html):
    """comments out of <style> and <script> blocks and the markup between them"""
    out, i = [], 0
    for m in re.finditer(r'(<style[^>]*>)(.*?)(</style>)|(<script[^>]*>)(.*?)(</script>)', html, flags=re.S):
        out.append(re.sub(r'<!--.*?-->', '', html[i:m.start()], flags=re.S))
        if m.group(1):
            out.append(m.group(1) + strip_css(m.group(2)) + m.group(3))
        else:
            out.append(m.group(4) + strip_js(m.group(5)) + m.group(6))
        i = m.end()
    out.append(re.sub(r'<!--.*?-->', '', html[i:], flags=re.S))
    # blank lines left behind by whole-line comments
    return re.sub(r'\n[ \t]*\n(?:[ \t]*\n)+', '\n\n', ''.join(out))
