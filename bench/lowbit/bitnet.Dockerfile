# Microsoft's bitnet.cpp (a llama.cpp fork with ternary kernels), for the
# official BitNet b1.58 2B4T file (ggml-model-i2_s.gguf). These are the
# steps its setup_env.py runs for that model on x86-64, without converting
# a model: generate the kernels, then build with the TL2 kernels off (i2_s).
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates cmake clang python3 python3-pip python3-venv build-essential libomp-dev && rm -rf /var/lib/apt/lists/*
RUN git clone --recursive https://github.com/microsoft/BitNet.git /bitnet
WORKDIR /bitnet
RUN python3 -m venv /venv && /venv/bin/pip install -q -r requirements.txt
RUN /venv/bin/python utils/codegen_tl2.py --model bitnet_b1_58-3B --BM 160,320,320 --BK 96,96,96 --bm 32,32,32 && \
    cmake -B build -DBITNET_X86_TL2=OFF -DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_EXAMPLES=ON -DLLAMA_BUILD_COMMON=ON -DLLAMA_BUILD_SERVER=ON && \
    cmake --build build --config Release -j 6 && ls build/bin
ENTRYPOINT ["/bitnet/build/bin/llama-server"]
