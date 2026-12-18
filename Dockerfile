FROM cloudron/base:5.1.0@sha256:1c0666c9abe9e2090d33686826d4e97769b799124573118d41e0d7485135748e
ENV PATH=/usr/local/node-24.19.0/bin:$PATH
WORKDIR /app/code
COPY . /app/code/
RUN chmod +x start.sh && npm test && ./source.sh
CMD ["/app/code/start.sh"]
