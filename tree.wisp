; tree.wisp — the tree's server (docs/TREE.md, experiment 0350): it serves the tree's page and the
; files it loads, and the trust root its identities start from, and nothing else. It reads no
; field: the page reads the events itself from a field viewer's stream on the same origin
; (field-view's docs/STREAM.md), so this actor needs no connection to anything, no files and no key.
;
;   GET <base>/tree                    308 to <base>/tree/
;   GET <base>/tree/, <base>/tree/<id> the page (web/tree.html); <id> is 8 to 64 lowercase hex
;   GET <base>/tree/a/<name>           a file the page loads, by exact name (assets.wisp)
;   GET <base>/tree/trust              the trust root (TREE.md 5.3): "registrar <key>" and
;                                      "pinned <name> <key>" lines, from tree-start's args,
;                                      which the host sets; never read from the field
;
; Anything else is 404, and any method but GET 405. Every answer closes its connection. A request
; head over HEAD-MAX bytes is refused with 431. <base> is "" for "/", or a path such as /personal.
(module tree
  (provide tree-connection tree-data tree-closed tree-start trust-text)
  (require assets "./assets.wisp")

  (define HEAD-MAX 8000)
  ; the page's CSP: its own scripts, styles and streams, nothing inline, no frames
  (define CSP "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
  (define b-space (string-ref " " 0))
  (define b-comma (string-ref "," 0))

  ; 0 the base ("" for "/"), 1 the trust text
  (define CONF (vector "" ""))
  ; connection -> the bytes of its request head so far
  (define BUF (hash-map))

  (define split-from (lambda (s b i acc)
    (let (j (string-index s b i))
      (let (end (if (< j 0) (string-len s) j))
        (let (acc2 (if (< i end) (list-push acc (substring s i end)) acc))
          (if (< j 0) acc2 (split-from s b (+ j 1) acc2)))))))
  ; split, keeping empty parts
  (define split-keep (lambda (s b i acc)
    (let (j (string-index s b i))
      (if (< j 0) (list-push acc (substring s i (string-len s)))
        (split-keep s b (+ j 1) (list-push acc (substring s i j)))))))
  (define to-cons (lambda (xs) (to-cons-from xs (- (length xs) 1) (list))))
  (define to-cons-from (lambda (xs j acc)
    (if (< j 0) acc (to-cons-from xs (- j 1) (cons (list-get xs j) acc)))))
  (define has-prefix (lambda (s p)
    (if (< (string-len s) (string-len p)) 0 (string=? (substring s 0 (string-len p)) p))))
  (define find-str (lambda (s pat i)
    (if (< (string-len s) (+ i (string-len pat))) -1
      (if (string=? (substring s i (+ i (string-len pat))) pat) i (find-str s pat (+ i 1))))))
  (define num->str (lambda (n)
    (if (< n 10) (substring "0123456789" n (+ n 1))
      (string-append (num->str (/ n 10)) (num->str (- n (* 10 (/ n 10))))))))
  (define hex-ok (lambda (t i)
    (if (= i (string-len t)) 1
      (let (n (s32 (string-ref t i)))
        (if (or (and (<= 48 n) (<= n 57)) (and (<= 97 n) (<= n 102))) (hex-ok t (+ i 1)) 0)))))
  (define key-ok (lambda (k) (if (= (string-len k) 64) (hex-ok k 0) 0)))
  (define anchor-ok (lambda (s) (if (and (<= 8 (string-len s)) (<= (string-len s) 64)) (hex-ok s 0) 0)))

  ; ── the trust root (TREE.md 5.3) ──────────────────────────────────────
  ; registrars "-" or keys k1,k2; pinned "-" or name:key,... (a name 1-64 of a-z 0-9 . _ -, a key
  ; 64 lowercase hex) -> the trust text, or "bad" if either is malformed
  (define name-ok (lambda (s i)
    (if (= i (string-len s)) (if (and (< 0 i) (<= i 64)) 1 0)
      (let (n (s32 (string-ref s i)))
        (if (or (and (<= 97 n) (<= n 122)) (and (<= 48 n) (<= n 57)) (= n 46) (= n 95) (= n 45)) (name-ok s (+ i 1)) 0)))))
  (define registrar-lines (lambda (ks out)
    (if (null? ks) out
      (if (= (key-ok (car ks)) 0) "bad" (registrar-lines (cdr ks) (string-append out "registrar " (car ks) "\n"))))))
  (define pinned-lines (lambda (ps out)
    (if (null? ps) out
      (let (c (string-index (car ps) (string-ref ":" 0) 0))
        (if (< c 0) "bad"
          (let (name (substring (car ps) 0 c))
            (let (k (substring (car ps) (+ c 1) (string-len (car ps))))
              (if (or (= (name-ok name 0) 0) (= (key-ok k) 0)) "bad"
                (pinned-lines (cdr ps) (string-append out "pinned " name " " k "\n"))))))))))
  (define trust-text (lambda (registrars pinned)
    (let (r (if (string=? registrars "-") "" (registrar-lines (to-cons (split-keep registrars b-comma 0 (list))) "")))
      (let (p (if (string=? pinned "-") "" (pinned-lines (to-cons (split-keep pinned b-comma 0 (list))) "")))
        (if (or (string=? r "bad") (string=? p "bad")) "bad" (string-append r p))))))

  ; ── answers ───────────────────────────────────────────────────────────
  (define done (lambda (cid what) (begin (map-delete! BUF cid) (tcp-close cid) what)))
  (define send-file (lambda (cid type body)
    (begin
      (tcp-send cid (string-append "HTTP/1.1 200 OK\r\nContent-Type: " type "; charset=utf-8\r\nContent-Length: "
        (num->str (string-len body)) "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"
        "Content-Security-Policy: " CSP "\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n" body))
      (done cid "served"))))
  (define refuse (lambda (cid status)
    (begin
      (tcp-send cid (string-append "HTTP/1.1 " status "\r\nContent-Length: 0\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"))
      (done cid "refused"))))
  ; a file by name: TREE-ASSETS is a list of parts (the bundler's 64 KB a file), each a list of
  ; (name content-type text)
  (define asset-in (lambda (name as)
    (if (null? as) (list) (if (string=? (car (car as)) name) (car as) (asset-in name (cdr as))))))
  (define asset (lambda (name parts)
    (if (null? parts) (list)
      (let (a (asset-in name (car parts))) (if (null? a) (asset name (cdr parts)) a)))))

  ; rel: the request's path after <base>, its query dropped
  (define route (lambda (cid rel)
    (if (string=? rel "/tree")
      (begin
        (tcp-send cid (string-append "HTTP/1.1 308 Permanent Redirect\r\nLocation: " (vector-ref CONF 0) "/tree/\r\n"
          "Content-Length: 0\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"))
        (done cid "redirect"))
    (if (string=? rel "/tree/") (send-file cid "text/html" TREE-HTML)
    (if (string=? rel "/tree/trust") (send-file cid "text/plain" (vector-ref CONF 1))
    (if (= (has-prefix rel "/tree/a/") 1)
      (let (a (asset (substring rel 8 (string-len rel)) TREE-ASSETS))
        (if (null? a) (refuse cid "404 Not Found") (send-file cid (list-get a 1) (list-get a 2))))
    (if (and (= (has-prefix rel "/tree/") 1) (= (anchor-ok (substring rel 6 (string-len rel))) 1)) (send-file cid "text/html" TREE-HTML)
      (refuse cid "404 Not Found"))))))))
  (define answer (lambda (cid head)
    (let (line (substring head 0 (let (e (find-str head "\r\n" 0)) (if (< e 0) (string-len head) e))))
      (let (w (split-from line b-space 0 (list)))
        (if (or (< (length w) 2) (if (string=? (list-get w 0) "GET") 0 1)) (refuse cid "405 Method Not Allowed")
          (let (target (let (t (list-get w 1)) (let (q (string-index t (string-ref "?" 0) 0)) (if (< q 0) t (substring t 0 q)))))
            (let (base (vector-ref CONF 0))
              (if (= (has-prefix target (string-append base "/tree")) 0) (refuse cid "404 Not Found")
                (route cid (substring target (string-len base) (string-len target)))))))))))

  ; ── handlers ──────────────────────────────────────────────────────────
  (define tree-connection (lambda (cid)
    (begin (tcp-activate cid) (tcp-set-active cid "active") (map-set! BUF cid "") "connected")))
  (define tree-data (lambda (e)
    (let (cid (car e))
      (match (map-get BUF cid)
        ((none) "ignored")
        ((some old)
          (let (buf (string-append old (bytes->string (car (cdr e)))))
            (let (h (find-str buf "\r\n\r\n" 0))
              (if (< h 0)
                (if (< HEAD-MAX (string-len buf)) (refuse cid "431 Request Header Fields Too Large")
                  (begin (map-set! BUF cid buf) "partial"))
                (answer cid (substring buf 0 (+ h 2)))))))))))
  (define tree-closed (lambda (e) (begin (map-delete! BUF (car e)) "closed")))

  ; addr: where to listen (127.0.0.1:<port>); base: "/" or a path not ending in /; registrars and
  ; pinned: the trust root (trust-text). A malformed trust root stops the start.
  (define tree-start (lambda (addr base registrars pinned)
    (let (tt (trust-text registrars pinned))
      (if (string=? tt "bad") (error "registrars: - or 64-hex keys k1,k2; pinned: - or name:key,name:key")
        (begin
          (vector-set! CONF 0 (if (string=? base "/") "" base))
          (vector-set! CONF 1 tt)
          (if (<= 0 (find-str (help "tcp") "tcp-set-read-timeout" 0)) (tcp-set-read-timeout 10000) 0)
          (if (<= 0 (find-str (help "tcp") "tcp-set-write-timeout" 0)) (tcp-set-write-timeout 10000) 0)
          (tcp-listen addr))))))
)
