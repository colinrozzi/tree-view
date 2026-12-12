; package-start.wisp — the tree's start file as a bundled package: tree.wisp and its files
; (assets.wisp) are built into the package (package.sh), so nothing is read from disk. Its config
; comes from the manifest's initial_state: listen (127.0.0.1:<port>), base (the field's page path:
; "/", or a path not ending in /, the same base its field viewer serves at), and the trust root
; (docs/TREE.md 5.3): registrars ("-", or keys k1,k2) and pinned ("-", or name:key,name:key). A
; missing or malformed arg stops the start file, so the tree never runs half-configured.
(require tree "./tree.wisp")
(event-buffer 64)
(define on-connection (lambda (cid) (tree-connection cid)))
(define on-data (lambda (e) (tree-data e)))
(define on-close (lambda (e) (tree-closed e)))
(define listen (start-arg "listen"))
(define base (start-arg "base"))
(define registrars (start-arg "registrars"))
(define pinned (start-arg "pinned"))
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
(tree-start listen base registrars pinned)
