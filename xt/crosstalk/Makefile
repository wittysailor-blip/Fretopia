# Crosstalk engine: host tests and the WebAssembly module the app embeds.
#   make test   host build of the engine + §13 vectors (and the elementary-function check)
#   make wasm   xt.wasm (clang, wasm32, no libc) and ../src/xt_wasm.js (base64, embedded by build.py)
FLAGS = -std=c++17 -O2 -ffp-contract=off -fno-fast-math -fno-exceptions -Wall -Wextra

test: xt_test
	./xt_test

xt_test: xt.cpp xt_math.cpp xt_front.cpp xt_notes.cpp xt_api.cpp xt_test.cpp xt.h xt_front.h xt_notes.h front_test.cpp notes_test.cpp
	g++ $(FLAGS) -o xt_test xt.cpp xt_math.cpp xt_front.cpp xt_notes.cpp xt_api.cpp xt_test.cpp front_test.cpp notes_test.cpp -lm

wasm: ../src/xt_wasm.js

xt.wasm: xt.cpp xt_math.cpp xt_front.cpp xt_notes.cpp xt_api.cpp xt.h xt_front.h xt_notes.h
	clang++ --target=wasm32 -nostdlib -fno-builtin-memset -fno-rtti $(FLAGS) -Wl,--no-entry -Wl,--export-dynamic \
	  -Wl,--initial-memory=8388608 -Wl,-z,stack-size=262144 -o xt.wasm xt.cpp xt_math.cpp xt_front.cpp xt_notes.cpp xt_api.cpp

../src/xt_wasm.js: xt.wasm
	python3 -c "import base64;open('../src/xt_wasm.js','w').write('/* built by crosstalk/Makefile from xt.cpp: do not edit */\nconst XT_WASM_B64=\"'+base64.b64encode(open('xt.wasm','rb').read()).decode()+'\";\n')"

clean:
	rm -f xt_test xt.wasm

xt_dump: xt.cpp xt_math.cpp xt_front.cpp xt_notes.cpp xt_api.cpp xt_dump.cpp xt.h xt_front.h xt_notes.h
	g++ $(FLAGS) -o xt_dump xt.cpp xt_math.cpp xt_front.cpp xt_notes.cpp xt_api.cpp xt_dump.cpp -lm
