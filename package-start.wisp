; package-start.wisp — the tree's start file as a bundled package: tree.wisp and its files
; (assets.wisp) are built into the package (package.sh), so nothing is read from disk. Its config
; comes from the manifest's initial_state: listen (127.0.0.1:<port>), base (the field's page path:
; "/", or a path not ending in /, the same base its field viewer serves at), and the trust root
; (docs/TREE.md 5.3): trust, how many lines it has (0 to 256), then trust-1 .. trust-<n>, one line
; each, "registrar <key>" or "pinned <name> <key>" (a line an arg: a start arg is at most 256 bytes,
; so a list in one arg runs out). A missing or malformed arg stops the start file, so the tree never
; runs half-configured.
(require tree "./tree.wisp")
(event-buffer 64)
(define on-connection (lambda (cid) (tree-connection cid)))
(define on-data (lambda (e) (tree-data e)))
(define on-close (lambda (e) (tree-closed e)))
(define listen (start-arg "listen"))
(define base (start-arg "base"))
(define digits (lambda (s i acc)
  (if (= i (string-len s)) acc
    (let (d (- (s32 (string-ref s i)) 48)) (if (or (< d 0) (< 9 d)) -1 (digits s (+ i 1) (+ (* acc 10) d)))))))
(define num->str (lambda (n)
  (if (< n 10) (substring "0123456789" n (+ n 1)) (string-append (num->str (/ n 10)) (num->str (- n (* 10 (/ n 10))))))))
(define trust-n (let (t (start-arg "trust")) (if (or (= (string-len t) 0) (< 3 (string-len t))) -1 (digits t 0 0))))
(if (or (< trust-n 0) (< 256 trust-n)) (error "arg trust: how many trust lines, 0 to 256") 0)
; trust-1 .. trust-<n>, as a cons list, first first
(define trust-lines (lambda (i acc) (if (< i 1) acc (trust-lines (- i 1) (cons (start-arg (string-append "trust-" (num->str i))) acc)))))
(define loopback? (lambda (a)
  (if (< (string-len a) 11) 0 (string=? (substring a 0 10) "127.0.0.1:"))))
(if (= (loopback? listen) 0) (error "arg listen must be 127.0.0.1:<port>") 0)
(if (= (string-len base) 0) (error "arg base is empty") 0)
(if (string=? (substring base 0 1) "/") 0 (error "arg base must start with /"))
; base is plain path characters, so it can't break out of a header (it goes in a Location)
(define path-chars (lambda (s i)
  (if (= i (string-len s)) 1
    (let (c (s32 (string-ref s i)))
      (if (or (and (< 47 c) (< c 58)) (or (and (< 96 c) (< c 123)) (or (and (< 64 c) (< c 91)) (or (= c 47) (or (= c 45) (or (= c 95) (= c 46)))))))
        (path-chars s (+ i 1)) 0)))))
(if (= (path-chars base 0) 0) (error "arg base: letters, digits and / - _ . only") 0)
(if (and (< 1 (string-len base)) (string=? (substring base (- (string-len base) 1) (string-len base)) "/")) (error "arg base: / or a path not ending in /") 0)
(tree-start listen base (trust-lines trust-n (list)))
